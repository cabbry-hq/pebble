import type { PortableKey } from "@/lib/backup";
import { hash } from "./hash";

/**
 * Settings that hold many things (words, Styles, Snippets, the per-site
 * lists): two devices' changes to one merge item by item, rather than one
 * replacing the other whole.
 */
export const LISTS: ReadonlySet<PortableKey> = new Set([
  "personalWords",
  "styles",
  "snippets",
  "disabledSites",
  "siteStyles",
]);

/** Of those, the ones a first sync joins with the vault's (merge.ts). */
const JOINS: ReadonlySet<PortableKey> = new Set(["personalWords", "styles", "snippets"]);

type Item = [id: string, value: unknown];

/** A list setting as its items, each with what names it, in order; the first of a name counts. */
function items(key: PortableKey, value: unknown): Item[] {
  let all: Item[] = [];
  if (key === "siteStyles") {
    if (value && typeof value === "object" && !Array.isArray(value)) all = Object.entries(value);
  } else if (Array.isArray(value)) {
    const name = (v: unknown): string => {
      if (key === "personalWords") return String(v).toLowerCase();
      if (key === "disabledSites") return String(v);
      return String((v as { id?: unknown } | null)?.id);
    };
    all = value.map((v): Item => [name(v), v]);
  }
  const seen = new Set<string>();
  return all.filter(([id]) => !seen.has(id) && !!seen.add(id));
}

const build = (key: PortableKey, list: Item[]): unknown =>
  key === "siteStyles" ? Object.fromEntries(list) : list.map(([, v]) => v);

/**
 * `theirs` with this device's changes since `base` applied to it: what it
 * added, removed or edited. `base` is the value both last agreed on; without
 * one (undefined), nothing is removed and the two are joined. Where both
 * sides edited one item, theirs stands; an edit beats a removal. A Snippet
 * this device added whose trigger is taken stays out, and one it edited to a
 * trigger another has in the result stays as it is there.
 */
export function mergeList(key: PortableKey, base: unknown, mine: unknown, theirs: unknown): unknown {
  const before = new Map(items(key, base));
  const here = new Map(items(key, mine));
  const same = (a: unknown, b: unknown) => hash(a) === hash(b);
  const trigger = (s: unknown) => (s as { trigger?: unknown } | null)?.trigger;
  const out: Item[] = [];
  /** Items edited here, with theirs to fall back on. */
  const edited = new Map<string, unknown>();
  for (const [id, there] of items(key, theirs)) {
    const was = before.get(id);
    if (!here.has(id)) {
      // Removed here, unless it changed there since.
      if (!before.has(id) || !same(there, was)) out.push([id, there]);
    } else {
      const mineNow = here.get(id);
      const edit = before.has(id) && same(there, was) && !same(mineNow, was);
      if (edit) edited.set(id, there);
      out.push([id, edit ? mineNow : there]);
    }
  }
  // A Snippet edited here to a trigger another has in the result stays as it is there, until none clash.
  for (let clash = key === "snippets"; clash;) {
    const count = new Map<unknown, number>();
    for (const [, s] of out) count.set(trigger(s), (count.get(trigger(s)) ?? 0) + 1);
    clash = false;
    for (const item of out) {
      if (!edited.has(item[0]) || count.get(trigger(item[1]))! < 2) continue;
      item[1] = edited.get(item[0]);
      edited.delete(item[0]);
      clash = true;
    }
  }
  const taken = new Set(out.map(([id]) => id));
  const triggers = new Set(key === "snippets" ? out.map(([, s]) => trigger(s)) : []);
  for (const [id, value] of here) {
    if (taken.has(id)) continue;
    // Removed there, unless it changed here since.
    if (before.has(id) && same(value, before.get(id))) continue;
    if (key === "snippets") {
      if (triggers.has(trigger(value))) continue;
      triggers.add(trigger(value));
    }
    out.push([id, value]);
  }
  return build(key, out);
}

/** A first sync: the vault's words, Styles and Snippets with this device's after them; anything else, the vault's. */
export function join(key: PortableKey, theirs: unknown, mine: unknown): unknown {
  if (!JOINS.has(key) || !Array.isArray(theirs) || !Array.isArray(mine)) return theirs;
  return mergeList(key, undefined, mine, theirs);
}
