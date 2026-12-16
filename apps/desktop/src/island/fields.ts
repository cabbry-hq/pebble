import type { CaretRect } from "@/lib/field/caret";
import { wordBefore } from "@/lib/field/edit";
import type { FieldEvent, NativeField } from "~/native";

/** Comparing the fields Rust reports, and reading what's before the caret. */

export const near = (a: CaretRect, b: CaretRect) => Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1;

/** The same text either side of the caret: nothing was typed and the caret didn't move. */
export const sameText = (a: NativeField | null, b: NativeField | null) =>
  !!a && !!b && a.app === b.app && a.before === b.before && a.after === b.after;

/**
 * The box's text changed (typed, deleted, pasted), not only where its caret
 * is. `before` is the box Rust reported last, if it's this one.
 */
export const edited = (before: NativeField | null, f: NativeField) =>
  !before ||
  before.app !== f.app ||
  f.length !== before.length ||
  (f.offset === before.offset && (f.before !== before.before || f.after !== before.after));

/** Both in one app: Rewrites and their keys stay with the app they came from. */
export const sameApp = (a: NativeField | null, b: NativeField | null) => !!a && !!b && a.app === b.app;
/** The box an event is about, its text out of date or not (`stale`). */
export const boxOf = (e: FieldEvent) => e.field ?? e.stale ?? null;

/**
 * `;name` right before the caret: a Snippet's name, which takes digits as the
 * spelling word doesn't. The mark counts only at the start of a word.
 */
export function snippetBefore(f: NativeField): string | null {
  if (/^[\p{L}\p{N}]/u.test(f.after)) return null; // mid-name
  const hit = /(?:^|[\s([{"'“‘])(;[\p{L}\p{N}]{1,24})$/u.exec(f.before);
  return hit ? hit[1] : null;
}

/** The word, or `;snippet` name, the caret is at the end of: where it starts in the box, and the point the Island anchors to. */
export interface WordAt {
  word: string;
  snippet: boolean;
  start: number | null;
  at: CaretRect;
}

/**
 * The word the caret is at the end of. None for a single letter, or for a word
 * typed right after @ or #: a mention or tag, which the app completes itself.
 */
export function wordAt(f: NativeField): WordAt | null {
  const snippet = snippetBefore(f);
  // A name ending in a digit isn't a word to Rust, so it may only know where the caret is.
  const at = snippet ? (f.anchor ?? f.caret) : f.anchor;
  if (!at) return null;
  let index = f.before.length - (snippet?.length ?? 0);
  let word = snippet ?? "";
  if (!snippet) {
    const hit = wordBefore(f.before + f.after, f.before.length);
    if (!hit || hit.word.length < 2 || /[@#]/.test(f.before[hit.start - 1] ?? "")) return null;
    index = hit.start;
    word = hit.word;
  }
  // `before` is a window that slides as the text grows, so a word is known by where it starts.
  const start = f.offset === null ? null : f.offset - (f.before.length - index);
  return { word, snippet: !!snippet, start, at };
}
