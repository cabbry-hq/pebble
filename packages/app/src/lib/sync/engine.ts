import { PORTABLE_KEYS, type PortableKey } from "@/lib/backup";
import { host, type HostStorage, type StorageChange } from "@/lib/host";
import * as settings from "@/lib/storage";
import { syncState, type SyncState } from "@/lib/sync-state";
import { deriveKeys, open, seal, type SyncKeys } from "./keys";
import { hash, leaveOut, merge, type Base, type Contents, type Edit } from "./merge";
import { Conflict, SyncError, vault } from "./server";

/**
 * Pro: words, Styles, Snippets and settings follow the writer to every copy of
 * Pebble (Chrome, Firefox, the desktop app) that has their Pro key, through
 * Pebble's sync server (apps/sync), encrypted here first (keys.ts).
 *
 * Runs in one long-lived place per app: the extension's background, the
 * desktop's Island window. Each exchange reads the vault, merges (merge.ts),
 * stores what's newer elsewhere and writes back what's newer here; a write
 * that lands on top of another device's reads and merges again.
 */

/**
 * This device's record, per vault: starts over for another Pro key. `asRead`
 * marks one this Pebble kept, which never runs ahead of the vault; an older
 * Pebble's (without it) may (merge.ts `legacy`).
 */
const record = settings.storageItem<{ id: string; keys: Record<string, Base>; asRead?: true }>("local:syncBase", {
  id: "",
  keys: {},
});
/** When each synced setting last changed here, whether sync was on or not (merge.ts `Edit`). */
const EDITS = "syncEdits";
const edits = settings.storageItem<Partial<Record<string, Edit>>>(`local:${EDITS}`, {});

/** Encrypted settings stay well under the server's cap (apps/sync MAX_DATA). */
const MAX_JSON = 200_000;
const PUSH_AFTER_MS = 1500;
const TRIES = 4;

const portable = new Set<string>(PORTABLE_KEYS);
let derived: { licence: string; keys: Promise<SyncKeys> } | null = null;

function keysFor(licence: string): Promise<SyncKeys> {
  if (derived?.licence !== licence) derived = { licence, keys: deriveKeys(licence) };
  return derived.keys;
}

/** One exchange at a time here: each reads, then writes, the same record. */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
}

/**
 * Notes when synced settings change, so a change made offline keeps its own
 * time rather than the time it finally syncs. One write at a time; an
 * exchange waits for them before it reads.
 */
let noting: Promise<unknown> = Promise.resolve();
function noteEdits(storage: HostStorage, changes: Record<string, StorageChange>) {
  const at = Date.now();
  const changed = Object.entries(changes).filter(([name]) => portable.has(name));
  if (!changed.length) return;
  const fresh = Object.fromEntries(changed.map(([name, c]) => [name, { h: hash(c.newValue), at }]));
  noting = noting
    .then(async () => {
      const got = (await storage.get([EDITS]))[EDITS] as Record<string, Edit> | undefined;
      await storage.set({ [EDITS]: { ...got, ...fresh } });
    })
    .catch(() => {});
}

/** The Pro key, when sync is on and Pro is live; otherwise null. */
async function activeKey(): Promise<string | null> {
  const [on, license] = await Promise.all([settings.syncEnabled.getValue(), settings.license.getValue()]);
  return on && license.paid && license.key ? license.key : null;
}

function parse(text: string): Contents {
  const contents = JSON.parse(text) as Partial<Contents>;
  if (!contents || typeof contents.keys !== "object" || !contents.keys) throw new Error("not Pebble's");
  return { v: 1, keys: contents.keys };
}

/**
 * One exchange. `live` says whether sync is still on for the same Pro key: it's
 * asked after each wait before anything is written, and the exchange stops
 * there when it isn't (sync turned off, or forgotten). False when it stopped.
 */
async function exchange(keys: SyncKeys, live: () => Promise<boolean>): Promise<boolean> {
  const remote = vault(keys);
  const kind = host().kind;
  for (let attempt = 0; attempt < TRIES; attempt++) {
    const stored = await remote.read();
    let contents: Contents | null = null;
    if (stored) {
      try {
        contents = parse(await open(keys, stored.data));
      } catch {
        throw new SyncError("The synced copy can't be read with this Pro key.");
      }
    }
    await noting;
    const [local, mine, changes] = await Promise.all([
      host().storage.get(PORTABLE_KEYS),
      record.getValue(),
      edits.getValue(),
    ]);
    const base = mine.id === keys.id ? mine.keys : {};
    const legacy = mine.id === keys.id && !mine.asRead;
    let result = merge(local, base, contents, kind, Date.now(), changes, legacy);
    /** Whether the record this exchange keeps is wholly this Pebble's: one an older Pebble left stays so while any of it does. */
    let asRead: true | undefined = true;
    if (!(await live())) return false;
    // A setting changed here since the read (in Settings, say) isn't stored over: the next exchange has
    // it. The store follows this look with nothing else waited on, to leave a change the least room.
    const names = Object.keys(result.apply) as PortableKey[];
    if (names.length) {
      const now = await host().storage.get(names);
      const moved = names.filter((k) => k in now !== k in local || hash(now[k]) !== hash(local[k]));
      if (moved.length) {
        result = leaveOut(result, moved, base, contents, kind);
        // Those settings keep the older Pebble's record, which may be ahead of the vault.
        if (legacy) asRead = undefined;
      }
      if (Object.keys(result.apply).length) await host().storage.set(result.apply);
    }
    // Until the write lands, the record holds the vault as read, not what this device sends.
    await record.setValue({ id: keys.id, keys: result.changed ? result.read : result.base, asRead });
    if (!result.changed) return true;
    const text = JSON.stringify(result.contents);
    if (text.length > MAX_JSON) throw new SyncError("Too much to sync. Remove some words or Snippets.");
    const sealed = await seal(keys, text);
    if (!(await live())) return false;
    const written = await remote.write(stored?.version ?? 0, sealed);
    if (!(written instanceof Conflict)) {
      // Forgotten while the write was out: the record stays cleared.
      if (!(await live())) return false;
      await record.setValue({ id: keys.id, keys: result.base, asRead });
      return true;
    }
    // Another device wrote first: read what it wrote and merge again.
  }
  throw new SyncError("Other devices kept syncing at the same moment. It tries again soon.");
}

async function run(): Promise<SyncState> {
  if (!(await activeKey())) return syncState.getValue();
  if ((await host().dataConsent?.allowed()) === false) {
    const error = `${host().browserName ?? "The browser"} isn't letting Pebble send settings. Turn sync off and on to allow it.`;
    await syncState.setValue({ ...(await syncState.getValue()), error });
    return syncState.getValue();
  }
  return serial(async () => {
    // Again in turn: an exchange or "Forget" before this one may have turned sync off.
    const licence = await activeKey();
    if (!licence) return syncState.getValue();
    const live = async () => (await activeKey()) === licence;
    try {
      if ((await exchange(await keysFor(licence), live)) && (await live()))
        await syncState.setValue({ at: Date.now() });
    } catch (error) {
      console.warn("Pebble: sync:", error);
      const message = error instanceof SyncError ? error.message : "Sync didn't finish. It tries again soon.";
      // Keep the last good time: the Backup page shows both.
      if (await live()) await syncState.setValue({ ...(await syncState.getValue()), error: message });
    }
    return syncState.getValue();
  });
}

/** "Sync now" in Settings, and every few minutes from the app. */
export const syncNow = (): Promise<SyncState> => run();

/**
 * Turns sync off here, then deletes the synced copy once any exchange under
 * way has finished, so none writes it again after. When the server can't be
 * told, sync is as it was, so Settings still offers to try again.
 */
export async function forgetSynced(): Promise<SyncState> {
  const was = await settings.syncEnabled.getValue();
  await settings.syncEnabled.setValue(false);
  return serial(async () => {
    const license = await settings.license.getValue();
    try {
      if (license.key) await vault(await keysFor(license.key)).forget();
    } catch (error) {
      await settings.syncEnabled.setValue(was);
      throw error;
    }
    await record.setValue({ id: "", keys: {} });
    await syncState.setValue({});
    return {};
  });
}

/**
 * Once, where the app keeps running. A change to a synced setting goes out
 * shortly after; turning sync on (or Pro arriving) syncs at once. `every` is
 * how the app wakes it now and then for other devices' changes. Returns a stop.
 */
export function startSync(every?: (tick: () => void) => () => void): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void run(), PUSH_AFTER_MS);
  };
  const storage = host().storage;
  const unwatch = storage.onChanged((changes) => {
    noteEdits(storage, changes);
    const names = Object.keys(changes);
    if (names.includes("syncEnabled") || names.includes("license")) void run();
    else if (names.some((n) => portable.has(n))) soon();
  });
  const unschedule = every?.(() => void run());
  void run();
  return () => {
    clearTimeout(timer);
    unwatch();
    unschedule?.();
  };
}
