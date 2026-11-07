import { browser } from "#imports";
import { clean, PORTABLE_KEYS, type PortableKey } from "@/lib/backup";
import * as settings from "@/lib/storage";
import { split, storedBytes } from "@/lib/sync-chunks";

/**
 * Background only. Pro: the portable settings ride chrome.storage.sync, which
 * Chrome carries to every browser signed in to the same Google account. No
 * account of ours, no server.
 *
 * Each setting carries the time it last changed here, and the newest wins per
 * setting. Sync allows 8 KB an item, so the whole set is one JSON blob cut
 * into chunks, with a small meta item that says how many and who wrote them.
 */
const PREFIX = "pebble.sync.";
const META = `${PREFIX}meta`;
/** Bytes of one chunk as sync stores it (UTF-8 JSON); the item limit is 8,192 with its key. */
const CHUNK = 7000;
/** Sync holds 100 KB in all; ExtensionPay keeps a little there too. */
const MAX_BYTES = 90_000;
const PUSH_AFTER_MS = 1500;

interface Blob {
  keys: Partial<Record<PortableKey, { v: unknown; at: number }>>;
}
interface Meta {
  chunks: number;
  at: number;
  device: string;
}

export interface SyncState {
  /** Epoch ms of the last successful exchange. */
  at?: number;
  error?: string;
}
export const syncState = settings.storageItem<SyncState>("local:syncState", {});
const stamps = settings.storageItem<Partial<Record<PortableKey, number>>>("local:syncStamps", {});
const deviceId = settings.storageItem<string>("local:syncDevice", "");

const portable = new Set<string>(PORTABLE_KEYS);
/** Keys this worker is writing from sync: their change events aren't the writer's. */
const applying = new Map<string, number>();
let pushTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * One sync job at a time: stamping, pulling and pushing all read then write
 * the same items, so two at once would drop each other's changes.
 */
let queue: Promise<unknown> = Promise.resolve();
function serial<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
}

async function device(): Promise<string> {
  let id = await deviceId.getValue();
  if (!id) {
    id = crypto.randomUUID();
    await deviceId.setValue(id);
  }
  return id;
}

async function active(): Promise<boolean> {
  const [on, license] = await Promise.all([settings.syncEnabled.getValue(), settings.license.getValue()]);
  return on && license.paid;
}

async function readRemote(): Promise<{ meta: Meta; blob: Blob } | null> {
  const meta = (await browser.storage.sync.get(META))[META] as Meta | undefined;
  if (!meta?.chunks) return null;
  const names = Array.from({ length: meta.chunks }, (_, i) => `${PREFIX}${i}`);
  const parts = await browser.storage.sync.get(names);
  try {
    return { meta, blob: JSON.parse(names.map((n) => (parts[n] as string | undefined) ?? "").join("")) as Blob };
  } catch {
    return null; // Caught mid-write from another device: the next change event brings it whole.
  }
}

/** Takes every setting that changed more recently on another device; returns what was there. */
async function pull(): Promise<Blob | null> {
  const remote = await readRemote();
  if (!remote || typeof remote.blob?.keys !== "object" || !remote.blob.keys) return null;
  const mine = await stamps.getValue();
  const take: Record<string, unknown> = {};
  const taken: Partial<Record<PortableKey, number>> = {};
  for (const k of PORTABLE_KEYS) {
    const entry = remote.blob.keys[k];
    // Another device's data is checked like a backup file before it's stored.
    if (entry && typeof entry.at === "number" && entry.at > (mine[k] ?? 0) && k in clean({ [k]: entry.v })) {
      take[k] = entry.v;
      taken[k] = entry.at;
    }
  }
  if (Object.keys(take).length) {
    for (const k of Object.keys(take)) applying.set(k, (applying.get(k) ?? 0) + 1);
    await browser.storage.local.set(take);
    await stamps.setValue({ ...mine, ...taken });
  }
  return remote.blob;
}

async function push(): Promise<void> {
  const [values, mine, me] = await Promise.all([
    browser.storage.local.get([...PORTABLE_KEYS]),
    stamps.getValue(),
    device(),
  ]);
  const blob: Blob = { keys: {} };
  for (const k of PORTABLE_KEYS) if (k in values) blob.keys[k] = { v: values[k], at: mine[k] ?? 0 };
  const parts = split(JSON.stringify(blob), CHUNK);
  const count = parts.length;
  const chunks: Record<string, string> = {};
  parts.forEach((part, i) => (chunks[`${PREFIX}${i}`] = part));
  const total = Object.entries(chunks).reduce((n, [k, v]) => n + storedBytes(k, v), 0);
  if (total > MAX_BYTES)
    throw new Error("Too much to sync: Chrome sync holds about 100 KB. Remove some words or Snippets.");
  const before = (await browser.storage.sync.get(META))[META] as Meta | undefined;
  await browser.storage.sync.set({ ...chunks, [META]: { chunks: count, at: Date.now(), device: me } satisfies Meta });
  const stale = Array.from({ length: Math.max(0, (before?.chunks ?? 0) - count) }, (_, i) => `${PREFIX}${count + i}`);
  if (stale.length) await browser.storage.sync.remove(stale);
}

/** Pull what's newer elsewhere, then push only if this device has something newer still. */
const exchange = () =>
  serial(async () => {
    try {
      const remote = await pull();
      // Settings never changed since install (or from before sync) carry no time.
      // What this device has and the other devices didn't send counts as new.
      const [values, mine] = await Promise.all([browser.storage.local.get([...PORTABLE_KEYS]), stamps.getValue()]);
      const unstamped = PORTABLE_KEYS.filter((k) => k in values && !mine[k]);
      if (unstamped.length) {
        const now = Date.now();
        await stamps.setValue({ ...mine, ...Object.fromEntries(unstamped.map((k) => [k, now])) });
      }
      const stamped = await stamps.getValue();
      const newer = PORTABLE_KEYS.some((k) => k in values && (stamped[k] ?? 0) > (remote?.keys[k]?.at ?? -1));
      if (newer) await push();
      await syncState.setValue({ at: Date.now() });
    } catch (error) {
      await syncState.setValue({
        ...(await syncState.getValue()),
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

function schedulePush() {
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    void active().then((on) =>
      on
        ? serial(async () => {
            try {
              await push();
              await syncState.setValue({ at: Date.now() });
            } catch (error) {
              await syncState.setValue({ error: error instanceof Error ? error.message : String(error) });
            }
          })
        : undefined,
    );
  }, PUSH_AFTER_MS);
}

/** Once, at the top of the background worker. */
export function startSync() {
  browser.storage.onChanged.addListener((changes, area) => {
    if (area === "local") {
      const changed = Object.keys(changes).filter((k) => portable.has(k));
      const own = changed.filter((k) => {
        const n = applying.get(k);
        if (!n) return true;
        if (n > 1) applying.set(k, n - 1);
        else applying.delete(k);
        return false;
      });
      if (own.length) {
        const now = Date.now();
        void serial(async () =>
          stamps.setValue({ ...(await stamps.getValue()), ...Object.fromEntries(own.map((k) => [k, now])) }),
        );
        schedulePush();
      }
      // Turned on (or Pro arrived): catch up both ways now.
      if ("syncEnabled" in changes || "license" in changes) void active().then((on) => void (on && exchange()));
    } else if (area === "sync" && META in changes) {
      const meta = changes[META]?.newValue as Meta | undefined;
      void Promise.all([device(), active()]).then(([me, on]) => {
        if (on && meta && meta.device !== me) void exchange();
      });
    }
  });
  void active().then((on) => void (on && exchange()));
}

/** "Sync now" in settings. */
export async function syncNow(): Promise<SyncState> {
  if (!(await active())) return syncState.getValue();
  await exchange();
  return syncState.getValue();
}
