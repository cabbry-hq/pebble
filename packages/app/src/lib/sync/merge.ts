import { clean, PORTABLE_KEYS, type PortableKey } from "@/lib/backup";
import type { Snippet, Style } from "@/lib/storage";

/**
 * How one device's settings and the vault's come together. Pure: the engine
 * (engine.ts) reads and writes; this decides.
 *
 * Every setting in the vault carries the time it last changed. A device keeps,
 * per setting, the time and a hash of the value it last synced or changed
 * (`Base`). The newer side wins, one setting at a time. A setting this device
 * has never synced (just installed, or sync just turned on) is older than
 * anything in the vault, except for words, Styles and Snippets: those join the
 * vault's, so turning sync on never loses what a device already had.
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

/** What this device last synced or changed, per vault key. */
export interface Base {
  h: string;
  at: number;
}

/** Settings that list websites in the extension and apps on desktop: each kind keeps its own. */
const PER_KIND: ReadonlySet<PortableKey> = new Set(["siteStyles", "disabledSites"]);

export const vaultKey = (key: PortableKey, kind: "extension" | "desktop") =>
  PER_KIND.has(key) ? `${key}@${kind}` : key;

/** JSON with object keys sorted, so the same value always reads the same. */
export function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.keys(value)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((value as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  return JSON.stringify(value) ?? "null";
}

/** A short hash of a value (cyrb53): enough to notice a change. */
export function hash(value: unknown): string {
  const text = stable(value);
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

/** The vault's list with this device's additions after it. */
function join(key: PortableKey, theirs: unknown, mine: unknown): unknown {
  if (!Array.isArray(theirs) || !Array.isArray(mine)) return theirs;
  if (key === "personalWords") {
    const seen = new Set((theirs as string[]).map((w) => w.toLowerCase()));
    return [...theirs, ...(mine as string[]).filter((w) => !seen.has(w.toLowerCase()))];
  }
  if (key === "styles") {
    const ids = new Set((theirs as Style[]).map((s) => s.id));
    return [...theirs, ...(mine as Style[]).filter((s) => !ids.has(s.id))];
  }
  if (key === "snippets") {
    const ids = new Set((theirs as Snippet[]).map((s) => s.id));
    const triggers = new Set((theirs as Snippet[]).map((s) => s.trigger));
    return [...theirs, ...(mine as Snippet[]).filter((s) => !ids.has(s.id) && !triggers.has(s.trigger))];
  }
  return theirs;
}

export interface Merged {
  /** Settings to store on this device. */
  apply: Partial<Record<PortableKey, unknown>>;
  /** This device's record after the exchange. */
  base: Record<string, Base>;
  /** What the vault should hold. */
  contents: Contents;
  /** Whether the vault needs writing. */
  changed: boolean;
}

/**
 * `local` is this device's stored settings, `base` its record from the last
 * exchange, `vault` what the server holds (null: nothing yet).
 */
export function merge(
  local: Partial<Record<PortableKey, unknown>>,
  base: Record<string, Base>,
  vault: Contents | null,
  kind: "extension" | "desktop",
  now: number,
): Merged {
  const next: Record<string, Base> = { ...base };
  const keys: Record<string, Entry> = { ...vault?.keys };
  const apply: Merged["apply"] = {};
  let changed = !vault;

  for (const key of PORTABLE_KEYS) {
    const vk = vaultKey(key, kind);
    const has = key in local;
    const value = local[key];
    const theirs = vault?.keys[vk];
    // Another device's value is checked like a backup file before it's used.
    const usable = theirs && typeof theirs.at === "number" && key in clean({ [key]: theirs.v });
    const known = next[vk];

    if (has && known && known.h !== hash(value)) next[vk] = { h: hash(value), at: now }; // changed here
    const mine = has ? next[vk] : undefined;

    if (usable && !mine) {
      // Never synced here: the vault's, with this device's words, Styles and Snippets joined in.
      const joined = has ? join(key, theirs.v, value) : theirs.v;
      const grew = hash(joined) !== hash(theirs.v);
      if (!has || hash(joined) !== hash(value)) apply[key] = joined;
      next[vk] = { h: hash(joined), at: grew ? now : theirs.at };
      if (grew) {
        keys[vk] = { v: joined, at: now };
        changed = true;
      }
    } else if (usable && mine && theirs.at > mine.at) {
      // Newer elsewhere.
      if (hash(theirs.v) !== hash(value)) apply[key] = theirs.v;
      next[vk] = { h: hash(theirs.v), at: theirs.at };
    } else if (has) {
      // Newer here, or only here.
      const at = mine?.at ?? now;
      next[vk] = { h: hash(value), at };
      if (!theirs || theirs.at !== at || hash(theirs.v) !== hash(value)) {
        keys[vk] = { v: value, at };
        changed = true;
      }
    }
  }
  return { apply, base: next, contents: { v: 1, keys }, changed };
}
