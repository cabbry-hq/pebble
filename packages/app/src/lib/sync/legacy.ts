import { clean, PORTABLE_KEYS, type PortableKey } from "@/lib/backup";
import type { Snippet, Style } from "@/lib/storage";
import { hash } from "./hash";
import { vaultKey, type Base, type Contents, type Entry, type Merged } from "./merge";

/**
 * The merge extension 1.3.2 and desktop 0.1.5 run, as they shipped (less the
 * helpers it shares with merge.ts). Kept only so tests can check that those
 * Pebbles and this one sync one vault together without losing or fighting.
 * Don't change it: it stands for copies already in use.
 */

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

/**
 * `local` is this device's stored settings, `base` its record from the last
 * exchange, `vault` what the server holds (null: nothing yet).
 */
export function legacyMerge(
  local: Partial<Record<PortableKey, unknown>>,
  base: Record<string, Base>,
  vault: Contents | null,
  kind: "extension" | "desktop",
  now: number,
): Omit<Merged, "read"> {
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
