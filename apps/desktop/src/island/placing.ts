import type { CaretRect } from "@/lib/field/caret";
import { isLinux } from "@/lib/keys";
import type { PlacedMark } from "@/lib/marks/layer";
import { type Box, subtract } from "@/lib/marks/region";
import type { Mark } from "@/lib/marks/types";
import { markMoved } from "~/native";
import type { MarkBoxes, MarkSpan, NativeRect } from "~/native";

export type { MarkBoxes };

/** The view of a measuring the text moved during (`MOVED_MEANWHILE` in `linux/marks.rs`). */
export const MOVED_MEANWHILE = 2 ** 53;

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
async function measureNear(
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

/**
 * What's measured before the whole screenful: after a scroll (`scrolled`, the Marks on show before it)
 * they move by what a few of them did; just after an edit, those nearest the caret show first.
 */
export async function measureFirst(
  list: Mark[],
  scrolled: PlacedMark[],
  caret: number | null,
  typedAt: number,
  measure: (spans: MarkSpan[]) => Promise<MarkBoxes | null>,
): Promise<MarkBoxes | null> {
  const spans = list.map(({ start, end, text }) => ({ start, end, text }));
  return (await measureScrolled(list, scrolled, measure)) ?? measureNear(spans, caret, typedAt, measure);
}

/** How many of the Marks on show before a scroll are measured to learn how far it moved the text. */
const PROBES = 2;
/** On Linux, how many are asked where their first character went (`markMoved`, a call each). */
const LINUX_PROBES = 12;

/** How far the text moved, in the Island's pixels. */
export interface Shift {
  dx: number;
  dy: number;
}

const spanOf = ({ start, end, text }: Mark): MarkSpan => ({ start, end, text });

/** `count` of `shown`, spread through them. */
function spread<T>(shown: T[], count: number): T[] {
  if (shown.length <= count) return shown;
  return [
    ...new Set(Array.from({ length: count }, (_, k) => shown[Math.floor(((k + 1) * shown.length) / (count + 1))])),
  ];
}

/**
 * The shift most of `moves` agree on, to a pixel, or null when they don't: they moved apart (a
 * zoom, lines wrapping anew), or a virtualized editor gave one's line to other text.
 */
export function agreed(moves: Shift[]): Shift | null {
  let best: Shift[] = [];
  for (const m of moves) {
    const like = moves.filter((o) => Math.abs(o.dx - m.dx) <= 1 && Math.abs(o.dy - m.dy) <= 1);
    if (like.length > best.length) best = like;
  }
  return best.length * 2 > moves.length ? best[0] : null;
}

/** How far each of `probes` moved, measured again (`got`, in their order), from where it's drawn; none for one that changed width. */
function movesOf(probes: PlacedMark[], got: MarkBoxes): Shift[] {
  const { left, top } = got.frame;
  return probes.flatMap((p, k) => {
    const [now, then] = [got.boxes[k]?.[0], p.boxes[0]];
    if (!now || !then || Math.abs(now.width - then.width) > 1) return [];
    return [{ dx: now.left - left - then.left, dy: now.top - top - then.top }];
  });
}

/**
 * While the text scrolls (`follow.ts`), how far the Marks on show (`placed`, as drawn when last
 * measured, the text then at `view`) moved since: null when that can't be told. Linux asks where
 * their first characters went, a call each, from where that placing found them: one measured
 * later but dropped, as the text moved meanwhile, isn't what's drawn. Elsewhere two are measured
 * again.
 */
export async function probeShift(
  placed: PlacedMark[],
  view: number,
  measure: (spans: MarkSpan[]) => Promise<MarkBoxes | null>,
): Promise<Shift | null> {
  const shown = placed.filter((p) => p.boxes.length);
  if (!shown.length) return null;
  if (isLinux) {
    const probes = spread(shown, LINUX_PROBES);
    const moved = await markMoved(
      probes.map((p) => spanOf(p.mark)),
      view,
    ).catch(() => null);
    if (moved) return agreed(moved.flatMap((m) => (m ? [{ dx: m[0], dy: m[1] }] : [])));
  }
  const probes = spread(shown, PROBES);
  const got = await measure(probes.map((p) => spanOf(p.mark)));
  return got ? agreed(movesOf(probes, got)) : null;
}

/**
 * After a scroll (or a drag of the window) the Marks on show moved together. A few are measured:
 * if each moved by the same amount and kept its width, every Mark on show is placed moved by that
 * much at once, while the rest are measured. Null when none was found in sight, or they moved apart.
 */
async function measureScrolled(
  list: Mark[],
  placed: PlacedMark[],
  measure: (spans: MarkSpan[]) => Promise<MarkBoxes | null>,
): Promise<MarkBoxes | null> {
  const shown = placed.filter((p) => p.boxes.length && list.includes(p.mark));
  if (!shown.length) return null;
  const probes = spread(shown, PROBES);
  const got = await measure(probes.map((p) => spanOf(p.mark)));
  if (!got) return null;
  const moves = movesOf(probes, got);
  const shift = moves[0];
  if (!shift || moves.some((m) => Math.abs(m.dx) > 1 || Math.abs(m.dy - shift.dy) > 1)) return null;
  const { left, top } = got.frame;
  const was = new Map(shown.map((p) => [p.mark, p.boxes]));
  const boxes = list.map(
    (m) =>
      was
        .get(m)
        ?.map((r) => ({ left: r.left + left, top: r.top + top + shift.dy, width: r.width, height: r.height })) ?? null,
  );
  return { ...got, boxes, more: true };
}

/**
 * The Marks `got` found boxes for, each box taken into the frame's own coordinates; the rest as
 * `keep` had them. A line wholly above or below the part on screen is left out: its text is
 * scrolled away, but its underline, drawn just below it, would show inside the box (a line
 * scrolled under an editor's toolbar left a line with no word over it).
 */
export function placedFrom(list: Mark[], got: MarkBoxes, keep: PlacedMark[] = []): PlacedMark[] {
  const { left, top, height } = got.frame;
  const kept = new Map(keep.map((p) => [p.mark, p]));
  return list.flatMap((mark, i) => {
    const rects = got.boxes[i];
    if (!rects?.length) return kept.has(mark) ? [kept.get(mark)!] : [];
    const boxes = rects
      .map((r) => ({ left: r.left - left, top: r.top - top, width: r.width, height: r.height }))
      .filter((b) => b.top + b.height > 0 && b.top < height);
    return boxes.length ? [{ mark, boxes }] : [];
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
