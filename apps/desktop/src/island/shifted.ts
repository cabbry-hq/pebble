import type { PlacedMark } from "@/lib/marks/layer";
import type { Mark } from "@/lib/marks/types";

/** How long a Mark an edit moved stays on show where it was, if it isn't measured again by then. */
export const HOLD_MS = 300;

/**
 * Differs from the extension: The Marks an edit moved in the text stay on
 * show where they were until they are measured again, a few milliseconds
 * behind the text, since hidden they would blink on every key; the extension
 * measures the page at once. They are held here as unconfirmed: the Island
 * doesn't open on one, a scroll isn't judged by one, and one not measured
 * again within `HOLD_MS` hides (typing faster than the app answers). A
 * measuring cut short (seconds in a long document) leaves some unmeasured:
 * if the Mark furthest on it reached moved to another line (a line the edit
 * wrapped moves every line below it), those past it hide until measured.
 * `expired` is called when held Marks are due to hide (`expire`).
 */
export function createShifted(expired: () => void) {
  let held = new Map<Mark, { place: PlacedMark; since: number }>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Where the text sat when the held Marks were measured, as Rust numbers it: once it moves, no held place holds. */
  let heldView = -1;

  /** An edit moved these Marks: those on show are held as they are, since the first edit that moved them. */
  function hold(placed: PlacedMark[], moved: Set<Mark>, view: number, now = Date.now()) {
    if (heldView !== view) held = new Map();
    heldView = view;
    for (const p of placed) if (moved.has(p.mark) && !held.has(p.mark)) held.set(p.mark, { place: p, since: now });
    clearTimeout(timer);
    timer = setTimeout(expired, HOLD_MS);
  }

  /** Whether `mark` is on show where it was before an edit, not yet measured again. */
  function holds(mark: Mark): boolean {
    return held.has(mark);
  }

  /** What a measuring placed (`measured`, and the rest kept where they were), less held places it showed are stale. */
  function restore(measured: Set<Mark>, placed: PlacedMark[], view: number, now = Date.now()): PlacedMark[] {
    if (view !== heldView) held = new Map();
    if (!held.size) return placed;
    const probe = placed
      .filter((p) => measured.has(p.mark) && held.has(p.mark))
      .sort((a, b) => b.mark.start - a.mark.start)[0];
    const was = probe && held.get(probe.mark)?.place;
    for (const mark of measured) held.delete(mark);
    let stale = new Set<Mark>();
    if (probe && was && sameBoxes(probe, was)) {
      // The text from the furthest Mark measured on didn't move: those past it are where they were.
      for (const mark of held.keys()) if (mark.start > probe.mark.start) held.delete(mark);
    } else if (probe && was && !sameLines(probe, was)) {
      stale = new Set([...held.keys()].filter((m) => m.start > probe.mark.start));
    }
    for (const [mark, { since }] of held) if (now - since >= HOLD_MS) stale.add(mark);
    for (const mark of stale) held.delete(mark);
    return stale.size ? placed.filter((p) => !stale.has(p.mark)) : placed;
  }

  /** `placed` less the held Marks not measured again within `HOLD_MS`. */
  function expire(placed: PlacedMark[], now = Date.now()): PlacedMark[] {
    const old = new Set([...held].filter(([, { since }]) => now - since >= HOLD_MS).map(([mark]) => mark));
    if (!old.size) return placed;
    for (const mark of old) held.delete(mark);
    return placed.filter((p) => !old.has(p.mark));
  }

  function clear() {
    clearTimeout(timer);
    held = new Map();
    heldView = -1;
  }

  return { hold, holds, restore, expire, clear };
}

function sameBoxes(a: PlacedMark, b: PlacedMark): boolean {
  return (
    sameLines(a, b) &&
    a.boxes.every((r, i) => Math.abs(r.left - b.boxes[i].left) < 1 && Math.abs(r.width - b.boxes[i].width) < 1)
  );
}

/** Whether two places of a Mark are on the same lines: moved along them at most. */
function sameLines(a: PlacedMark, b: PlacedMark): boolean {
  return a.boxes.length === b.boxes.length && a.boxes.every((r, i) => Math.abs(r.top - b.boxes[i].top) < 1);
}
