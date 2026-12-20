import type { CaretRect } from "@/lib/field/caret";
import { isLinux } from "@/lib/keys";
import { shiftDismissed } from "@/lib/marks/dismissed";
import type { PlacedMark } from "@/lib/marks/layer";
import type { Mark } from "@/lib/marks/types";
import type { NativeField, NativeRect } from "~/native";

/** The box the Marks are for: the app and window it's in. */
export interface Box {
  app: string;
  title: string;
}

export const sameBox = (box: Box | null, f: NativeField) => !!box && box.app === f.app && box.title === f.title;
export const boxKey = (f: Box) => `${f.app}\n${f.title}`;

/** Something kept for each of the last `size` boxes; the one asked for or kept last is forgotten last. */
export function perBox<T>(size: number) {
  const kept = new Map<string, T>();
  return {
    get(box: Box): T | undefined {
      const key = boxKey(box);
      const value = kept.get(key);
      if (value !== undefined) this.set(box, value);
      return value;
    },
    set(box: Box, value: T) {
      const key = boxKey(box);
      kept.delete(key);
      kept.set(key, value);
      if (kept.size > size) kept.delete(kept.keys().next().value ?? "");
    },
    /** What was kept for the box, which is then forgotten. */
    take(box: Box): T | undefined {
      const key = boxKey(box);
      const value = kept.get(key);
      kept.delete(key);
      return value;
    },
  };
}

/** The dismissed Marks of the box a field is in, for the last `size` boxes. */
export function dismissedPerBox(size: number) {
  const sets = perBox<Set<string>>(size);
  return (f: NativeField): Set<string> => {
    const set = sets.get(f) ?? new Set<string>();
    sets.set(f, set);
    return set;
  };
}

/** The part of a long box checked, in its offsets; null for all of it. */
export type Part = { from: number; to: number } | null;

/**
 * The text to check of what Rust read from `offset` on, and the part of the box it is. Rust reads a
 * window of `window` units when it can't read the whole box (one near its end may come a little
 * short), cut wherever that falls: the word cut at either end is left out, or its tail ("aph" of
 * "Paragraph") would be marked.
 */
export function wholeWords(text: string, offset: number, length: number | null, window: number) {
  const cutStart = offset > 0;
  const cutEnd = text.length >= window && (length === null || offset + text.length < length);
  if (!cutStart && !cutEnd) return { text, offset, part: null };
  const from = cutStart ? text.search(/\s/) + 1 : 0;
  const to = cutEnd ? text.search(/\s\S*$/) + 1 : text.length;
  const whole = to > from ? text.slice(from, to) : text;
  const at = to > from ? offset + from : offset;
  return { text: whole, offset: at, part: { from: at, to: at + whole.length } };
}

/** A Mark found again by the next check: kept as it was, so it doesn't play its entrance again. */
export const sameMark = (m: Mark) => `${m.kind}:${m.start}:${m.end}:${m.text}`;

/** The Mark the caret is in, its text either side of the caret, and where its first line is. */
export interface MarkAtCaret {
  mark: Mark;
  before: string;
  after: string;
  anchor: CaretRect;
  /** The caret is right after the Mark: its help shows with nothing picked, so Enter still ends the line. */
  atEnd: boolean;
}

/** The placed Mark the caret of `f` is in, if it still reads as it did when checked. */
export function markAt(placed: PlacedMark[], frame: NativeRect, f: NativeField): MarkAtCaret | null {
  if (f.offset === null) return null;
  const caret = f.offset;
  for (const { mark, boxes } of placed) {
    if (caret < mark.start || caret > mark.end || !mark.candidates.length) continue;
    const before = mark.text.slice(0, caret - mark.start);
    const after = mark.text.slice(caret - mark.start);
    // Rust sends a window of text around the caret, which may be shorter than the Mark.
    const fits = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);
    const reversed = (s: string) => Array.from(s).reverse().join("");
    if (!fits(reversed(before), reversed(f.before)) || !fits(after, f.after)) continue;
    const first = boxes[0];
    return {
      mark,
      before,
      after,
      atEnd: caret === mark.end,
      anchor: { left: frame.left + first.left, top: frame.top + first.top, height: first.height },
    };
  }
  return null;
}

/**
 * The Marks left after an edit between two reads: those before it stay where they are, those after
 * it move by its length (`moved`, to be placed again), and those it touched go until the check finds
 * them again. Moves them in place, so a shown Mark keeps its element; dismissed Marks move too.
 */
export function shiftMarks(marks: Mark[], ignored: Set<string>, before: NativeField | null, f: NativeField) {
  // A box that doesn't say its length can't say how far the text after the edit moved.
  const known = before && f.length !== null && before.length !== null;
  const delta = known ? f.length! - before.length! : 0;
  // Text typed or pasted ends at the caret, so it starts that far before it; text deleted (Backspace
  // or Delete) started where the caret is after it. So a caret move the reads missed (End, then a
  // key, while the box's text was out of date) doesn't misplace the edit.
  const at =
    f.offset === null || delta === 0
      ? Math.min(before?.offset ?? 0, f.offset ?? 0)
      : delta > 0
        ? f.offset - delta
        : f.offset;
  // Where the edit ends in the text before it: past what it deleted.
  const cut = at + Math.max(0, -delta);
  // A dismissed Mark moves with its words too, so it stays away wherever the edit was.
  if (known) shiftDismissed(ignored, at, cut, delta);
  const kept: Mark[] = [];
  const moved = new Set<Mark>();
  for (const m of marks) {
    if (m.end < at) kept.push(m);
    else if (known && m.start > cut) {
      m.start += delta;
      m.end += delta;
      kept.push(m);
      moved.add(m);
    }
  }
  return { kept, moved };
}

/** The most text `NativeField.before` and `after` hold: an edit longer than that may hold anything. */
const SEEN = 16;

/**
 * Whether an edit between two reads added or took a line break (Enter, a paste, a Backspace
 * joining two lines), so every line below it moved. A long edit is taken to have.
 */
export function changesLines(before: NativeField | null, f: NativeField): boolean {
  if (!before || f.length === null || before.length === null) return true;
  const delta = f.length - before.length;
  if (delta === 0) return false;
  if (Math.abs(delta) > SEEN) return true;
  const text = delta > 0 ? f.before.slice(-delta) : before.before.slice(delta) + before.after.slice(0, -delta);
  return /[\n\r\u2028\u2029]/.test(text);
}

/**
 * Enter (or a paste of lines) between two reads: the caret went down a line or more, and every
 * line below the one it was on moved down as far. How far, and which Marks on show (`placed`,
 * in `frame`) were wholly below that line. Null when the edit took text, or the caret didn't go
 * down (the box scrolled to keep it in sight): those Marks hide until placed again.
 */
export function linesDown(
  before: NativeField | null,
  f: NativeField,
  frame: NativeRect | null,
): { dy: number; below: (p: PlacedMark) => boolean } | null {
  const [was, now] = [before?.caret, f.caret];
  if (!before || !was || !now || !frame || f.length === null || before.length === null) return null;
  if (f.length <= before.length) return null;
  const dy = now.top - was.top;
  if (dy < was.height / 2) return null;
  const line = was.top + was.height - frame.top;
  return { dy, below: (p) => p.boxes.length > 0 && p.boxes[0].top >= line - 1 };
}

/** The Marks an Enter moved (`moved`) that were below its line, moved `down` as far; null when it can't be told. */
export function movedDown(
  placed: PlacedMark[],
  moved: Set<Mark>,
  down: ReturnType<typeof linesDown>,
): { placed: PlacedMark[]; held: Set<Mark> } | null {
  if (!down) return null;
  const held = new Set(placed.filter((p) => moved.has(p.mark) && down.below(p)).map((p) => p.mark));
  const shift = (p: PlacedMark) => ({ mark: p.mark, boxes: p.boxes.map((b) => ({ ...b, top: b.top + down.dy })) });
  return { placed: placed.map((p) => (held.has(p.mark) ? shift(p) : p)), held };
}

/**
 * Linux: the text scrolled under a caret that stayed where it was in it (the app tells of the
 * caret moving on screen before Pebble's own look notices the scroll), so the Marks hide until
 * it settles rather than be placed mid-scroll. Windows and macOS have their own watch for that.
 */
export function scrolledUnder(before: NativeField | null, f: NativeField): boolean {
  const [was, now] = [before?.caret, f.caret];
  if (!isLinux || !before || !was || !now || f.offset === null || f.offset !== before.offset) return false;
  return Math.abs(now.top - was.top) >= 1 || Math.abs(now.left - was.left) >= 1;
}
