import { clean, PORTABLE_KEYS, type PortableKey } from "@/lib/backup";
import { hash } from "./hash";
import { join, LISTS, mergeList } from "./lists";

export { hash, stable } from "./hash";

/**
 * How one device's settings and the vault's come together. Pure: the engine
 * (engine.ts) reads and writes; this decides.
 *
 * Every setting in the vault carries the time it last changed. A device keeps,
 * per setting, what it last agreed with the vault (`Base`), so it can tell
 * which side changed since:
 * - only the vault: the vault's is taken, whatever its time;
 * - only here: this device's is written, stamped when it changed (`Edit`);
 * - both: words, Styles, Snippets and the per-site lists merge item by item
 *   (lists.ts); any other setting goes to the later change, and a tie to the
 *   greater hash, the same choice on every device.
 * A value written never carries a time at or below the one it replaces, so
 * every device, this Pebble or an older one, sees it as newer.
 *
 * A setting this device has never synced (just installed, or sync just turned
 * on) is older than anything in the vault, except for words, Styles and
 * Snippets: those join the vault's, so turning sync on never loses what a
 * device already had.
 */

/** One setting in the vault. */
export interface Entry {
  v: unknown;
  at: number;
}

/** The vault's contents once decrypted. Keys this Pebble doesn't know are kept as they are. */
export interface Contents {
  v: 1;
  keys: Record<string, Entry>;
}

/**
 * What this device last agreed with the vault, per vault key: the value's
 * hash and time, and for a list setting the value itself, the base its next
 * merge needs. Records an older Pebble wrote have no `v` (its two lists are
 * then joined); an older Pebble reading this one ignores it.
 */
export interface Base {
  h: string;
  at: number;
  v?: unknown;
}

/** When this device last changed a setting, and to what (its hash). Noted as it happens (engine.ts). */
export interface Edit {
  h: string;
  at: number;
}

/** Settings that list websites in the extension and apps on desktop: each kind keeps its own. */
const PER_KIND: ReadonlySet<PortableKey> = new Set(["siteStyles", "disabledSites"]);

export const vaultKey = (key: PortableKey, kind: "extension" | "desktop") =>
  PER_KIND.has(key) ? `${key}@${kind}` : key;

export interface Merged {
  /** Settings to store on this device. */
  apply: Partial<Record<PortableKey, unknown>>;
  /** This device's record once the vault holds `contents`. */
  base: Record<string, Base>;
  /**
   * Its record until then, and for good if the write never lands: the vault
   * as it was read. A setting the vault didn't have stays unknown, so a first
   * sync whose write fails still joins the next time.
   */
  read: Record<string, Base>;
  /** What the vault should hold. */
  contents: Contents;
  /** Whether the vault needs writing. */
  changed: boolean;
}

const valid = (key: PortableKey, value: unknown) => key in clean({ [key]: value });

/** Whether `keys` differs from the vault's: a new vault always does. */
const differs = (keys: Record<string, Entry>, vault: Contents | null) =>
  !vault ||
  Object.keys(keys).some((k) => keys[k] !== vault.keys[k]) ||
  Object.keys(vault.keys).some((k) => !(k in keys));

/**
 * `local` is this device's stored settings, `base` its record from the last
 * exchange, `vault` what the server holds (null: nothing yet), `edits` when
 * each setting last changed here. `legacy`: the record was kept by an older
 * Pebble, which stored what it was about to write before the write, so it
 * may hold a change the vault never got.
 */
export function merge(
  local: Partial<Record<PortableKey, unknown>>,
  base: Record<string, Base>,
  vault: Contents | null,
  kind: "extension" | "desktop",
  now: number,
  edits: Partial<Record<string, Edit>> = {},
  legacy = false,
): Merged {
  const next: Record<string, Base> = { ...base };
  const read: Record<string, Base> = { ...base };
  const keys: Record<string, Entry> = { ...vault?.keys };
  const apply: Merged["apply"] = {};

  for (const key of PORTABLE_KEYS) {
    const vk = vaultKey(key, kind);
    const has = key in local;
    const value = local[key];
    const h = hash(value);
    const theirs = vault?.keys[vk];
    // Another device's value is checked like a backup file before it's used.
    const ok = theirs && typeof theirs.at === "number" && valid(key, theirs.v) ? theirs : undefined;
    const known = base[vk];
    const record = (v: unknown, at: number): Base => (LISTS.has(key) ? { h: hash(v), at, v } : { h: hash(v), at });
    if (ok) read[vk] = record(ok.v, ok.at);
    // An older Pebble's record of a setting the vault hasn't got may be a write that never landed: not known.
    else if (legacy) delete read[vk];

    /** Stores the vault's here. */
    const take = (there: Entry) => {
      if (!has || hash(there.v) !== h) apply[key] = there.v;
      next[vk] = record(there.v, there.at);
    };
    /** Writes `v` to the vault (and stores it here if it isn't this device's value). */
    const put = (v: unknown, at: number) => {
      if (hash(v) !== h) apply[key] = v;
      next[vk] = record(v, at);
      keys[vk] = { v, at };
    };

    if (!has) {
      if (ok) take(ok);
      continue;
    }
    if (ok && hash(ok.v) === h) {
      next[vk] = record(value, ok.at); // the same on both sides
      continue;
    }
    /** A time past the vault's, so whatever replaces it reads as newer everywhere. */
    const after = (at: number) => (theirs && typeof theirs.at === "number" ? Math.max(at, theirs.at + 1) : at);
    const stamped = edits[key]?.h === h ? edits[key].at : now;

    if (!known) {
      // Never synced here.
      if (!theirs) put(value, stamped);
      else if (ok) {
        const joined = join(key, ok.v, value);
        if (hash(joined) === hash(ok.v)) take(ok);
        else put(joined, Math.max(now, ok.at + 1));
      }
      continue;
    }
    // An older Pebble's record matching this device but not a vault no newer than it: that
    // write never landed (cut off, or over the size cap). It's written now, whole and at its
    // own time, as that Pebble's next try would have: a list's removals stay removed.
    if (legacy && h === known.h && ok && ok.at <= known.at) {
      put(value, after(known.at));
      continue;
    }
    if (h === known.h) {
      // Unchanged here: whatever the vault holds now came later. A value this
      // Pebble can't read (from a newer one) stays as it is.
      if (ok) take(ok);
      else if (!theirs) put(value, known.at); // the vault was made again without it
      continue;
    }
    const at = Math.max(stamped, known.at + 1);
    if (!ok || hash(ok.v) === known.h) {
      put(value, after(at)); // changed here only
      continue;
    }
    // Changed on both sides.
    if (LISTS.has(key)) {
      const prior = known.v !== undefined && hash(known.v) === known.h ? known.v : undefined;
      const merged = mergeList(key, prior, value, ok.v);
      if (valid(key, merged)) {
        if (hash(merged) === hash(ok.v)) take(ok);
        else put(merged, after(at));
        continue;
      }
    }
    if (ok.at > at || (ok.at === at && hash(ok.v) > h)) take(ok);
    else put(value, after(at));
  }
  return { apply, base: next, read, contents: { v: 1, keys }, changed: differs(keys, vault) };
}

/**
 * `merged` without `skip`: those stay as they were here, in the vault and in
 * the record, for the next exchange. For settings that changed on this device
 * while the exchange ran.
 */
export function leaveOut(
  merged: Merged,
  skip: readonly PortableKey[],
  base: Record<string, Base>,
  vault: Contents | null,
  kind: "extension" | "desktop",
): Merged {
  const out = new Set(skip.map((key) => vaultKey(key, kind)));
  const restore = <T>(now: Record<string, T>, was: Record<string, T>) =>
    Object.fromEntries([
      ...Object.entries(now).filter(([k]) => !out.has(k)),
      ...Object.entries(was).filter(([k]) => out.has(k)),
    ]);
  const apply = Object.fromEntries(Object.entries(merged.apply).filter(([k]) => !skip.includes(k as PortableKey)));
  const keys = restore(merged.contents.keys, vault?.keys ?? {});
  return {
    apply,
    base: restore(merged.base, base),
    read: restore(merged.read, base),
    contents: { v: 1, keys },
    changed: differs(keys, vault),
  };
}
