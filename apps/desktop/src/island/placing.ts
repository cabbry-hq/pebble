import type { CaretRect } from "@/lib/field/caret";
import type { PlacedMark } from "@/lib/marks/layer";
import { type Box, subtract } from "@/lib/marks/region";
import type { Mark } from "@/lib/marks/types";
import type { MarkBoxes, MarkSpan, NativeRect } from "~/native";

export type { MarkBoxes };

/** How many times the spans left are asked for again: enough for a long body's screenful. */
const MORE_ROUNDS = 5;

/**
 * Rust measures the Marks for a limited time, nearest the caret first. Where
 * the app answers slowly (the new Outlook's long body costs half a second a
 * call), it stops with Marks in sight unmeasured and says so: those are asked
 * for again, and `drawn` gets the boxes found so far after each answer. Stops
 * when `still` says the Marks have changed or another placing began.
 */
export async function measureRest(
  spans: MarkSpan[],
  got: MarkBoxes,
  measure: (spans: MarkSpan[]) => Promise<MarkBoxes | null>,
  still: () => boolean,
  drawn: (got: MarkBoxes) => void,
): Promise<void> {
  let found = got;
  for (let round = 0; found.more && round < MORE_ROUNDS && still(); round++) {
    const left = spans.flatMap((_, i) => (found.boxes[i] ? [] : [i]));
    const again = await measure(left.map((i) => spans[i]));
    if (!again || !still()) return;
    // The text moved meanwhile: what was measured before is no longer where it was.
    const boxes = again.view === found.view ? [...found.boxes] : spans.map(() => null);
    left.forEach((i, k) => (boxes[i] = again.boxes[k] ?? null));
    found = { ...again, boxes };
    drawn(found);
  }
}

/** How many Marks nearest the caret are measured on their own first, this soon after an edit. */
const NEAR = 6;
const NEAR_AFTER_MS = 1500;

/**
 * Just after an edit, measures only the Marks nearest the caret (the word just typed among them), so
 * they show without waiting for the whole screenful: the answer has a place for every span, the rest
 * not reached. Null when it isn't worth a call of its own.
 */
export async function measureNear(
  spans: MarkSpan[],
  caret: number | null,
  typedAt: number,
  measure: (spans: MarkSpan[]) => Promise<MarkBoxes | null>,
): Promise<MarkBoxes | null> {
  if (caret === null || spans.length <= NEAR || Date.now() - typedAt > NEAR_AFTER_MS) return null;
  const near = spans
    .map((s, i) => [Math.min(Math.abs(s.start - caret), Math.abs(s.end - caret)), i])
    .sort((a, b) => a[0] - b[0])
    .slice(0, NEAR)
    .map(([, i]) => i);
  const got = await measure(near.map((i) => spans[i]));
  if (!got) return null;
  const boxes: MarkBoxes["boxes"] = spans.map(() => null);
  near.forEach((i, k) => (boxes[i] = got.boxes[k] ?? null));
  return { ...got, boxes, more: true };
}

/** The Marks `got` found boxes for, each box taken into the frame's own coordinates; the rest as `keep` had them. */
export function placedFrom(list: Mark[], got: MarkBoxes, keep: PlacedMark[] = []): PlacedMark[] {
  const { left, top } = got.frame;
  const kept = new Map(keep.map((p) => [p.mark, p]));
  return list.flatMap((mark, i) => {
    const rects = got.boxes[i];
    if (!rects?.length) return kept.has(mark) ? [kept.get(mark)!] : [];
    const boxes = rects.map((r) => ({ left: r.left - left, top: r.top - top, width: r.width, height: r.height }));
    return [{ mark, boxes }];
  });
}

/** Put the box's stand-in, which clips the Marks, over the box. */
export function standAt(stand: HTMLElement, frame: NativeRect) {
  const { left, top, width, height } = frame;
  Object.assign(stand.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
}

/**
 * Where the Marks may draw: the box (and `spill` past it) less what's in front of it. Null draws
 * everywhere; no frame with covers unknown draws nowhere.
 */
export function regionOf(frame: NativeRect | null, covers: NativeRect[] | null, spill: number): Box[] | null {
  if (!frame || !covers) return covers ? null : [];
  const { left, top, width, height } = frame;
  const room = { left: left - spill, top: top - spill, width: width + 2 * spill, height: height + 2 * spill };
  return covers.length ? subtract(room, covers) : null;
}

/** Where the Island's bar goes under a word: as wide as a few Candidates, and the gap above it. */
const BAR = { width: 320, height: 56 };

/**
 * Something in front of the box sits where the Island would open under the word at `anchor`
 * (Grammarly's card opens there for the same word): it opens above the line instead.
 */
export function coveredBelow(anchor: CaretRect | null, covers: NativeRect[]): boolean {
  if (!anchor) return false;
  const top = anchor.top + anchor.height;
  return covers.some(
    (r) =>
      r.left < anchor.left + BAR.width &&
      r.left + r.width > anchor.left &&
      r.top < top + BAR.height &&
      r.top + r.height > top,
  );
}
