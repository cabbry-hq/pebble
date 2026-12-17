import type { PlacedMark } from "@/lib/marks/layer";
import type { Mark } from "@/lib/marks/types";

/**
 * The Marks an edit moved in the text stay on show where they were until
 * they are measured again, a few milliseconds behind the text: hidden, they
 * would blink on every key. Differs from the extension, which measures the
 * page at once. A measuring cut short (seconds in a long document) leaves
 * some unmeasured: if the Mark furthest on it reached moved (a line the edit
 * wrapped moves every line below it), those past it hide until measured.
 */
export function createShifted() {
  let held = new Map<Mark, PlacedMark>();
  /** Where the text sat when the held Marks were measured, as Rust numbers it: once it moves, no held place holds. */
  let heldView = -1;

  /** An edit moved these Marks: those on show are held as they are. */
  function hold(placed: PlacedMark[], moved: Set<Mark>, view: number) {
    if (heldView !== view) held = new Map();
    heldView = view;
    for (const p of placed) if (moved.has(p.mark)) held.set(p.mark, p);
  }

  /** What a measuring placed (`measured`, and the rest kept where they were), less held places it showed are stale. */
  function restore(measured: Set<Mark>, placed: PlacedMark[], view: number): PlacedMark[] {
    if (view !== heldView) held = new Map();
    if (!held.size) return placed;
    const probe = placed
      .filter((p) => measured.has(p.mark) && held.has(p.mark))
      .sort((a, b) => b.mark.start - a.mark.start)[0];
    const was = probe && held.get(probe.mark);
    for (const mark of measured) held.delete(mark);
    if (!probe || !was || sameBoxes(probe, was)) {
      if (probe) held = new Map();
      return placed;
    }
    const stale = new Set([...held.keys()].filter((m) => m.start > probe.mark.start));
    for (const mark of stale) held.delete(mark);
    return placed.filter((p) => !stale.has(p.mark));
  }

  return { hold, restore };
}

function sameBoxes(a: PlacedMark, b: PlacedMark): boolean {
  return (
    a.boxes.length === b.boxes.length &&
    a.boxes.every((r, i) => {
      const s = b.boxes[i];
      return Math.abs(r.left - s.left) < 1 && Math.abs(r.top - s.top) < 1 && Math.abs(r.width - s.width) < 1;
    })
  );
}
