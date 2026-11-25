import type { PlacedMark } from "@/lib/marks/layer";
import type { Mark } from "@/lib/marks/types";

/**
 * The Marks an edit moved in the text hide until they are measured again,
 * since a line the edit wrapped moves every line below it. They are held here
 * with where they were: once the Mark furthest on that has been measured
 * again sits where it was, the text from there on didn't move, and the held
 * Marks past it show again at once, rather than waiting for a screenful of
 * measuring (seconds in a long document).
 */
export function createShifted() {
  let held = new Map<Mark, PlacedMark>();
  // Places held across a placing that drew would mix two layouts: a hold after one starts afresh.
  let draws = 0;
  let heldAt = -1;
  /** Where the text sat when the held Marks were measured, as Rust numbers it: once it moves, no held place holds. */
  let heldView = -1;

  /** An edit moved these Marks: those on show are held as they were. */
  function hold(placed: PlacedMark[], moved: Set<Mark>, view: number) {
    if (heldAt !== draws || heldView !== view) held = new Map();
    heldAt = draws;
    heldView = view;
    for (const p of placed) if (moved.has(p.mark)) held.set(p.mark, p);
  }

  /** What a measuring placed, with the held Marks the text past the edit kept where they were. */
  function restore(list: Mark[], placed: PlacedMark[], view: number): PlacedMark[] {
    draws++;
    if (view !== heldView) held = new Map();
    if (!held.size) return placed;
    const probe = placed.filter((p) => held.has(p.mark)).sort((a, b) => b.mark.start - a.mark.start)[0];
    const still = probe && sameBoxes(probe, held.get(probe.mark)!);
    for (const p of placed) held.delete(p.mark);
    if (!still) return placed;
    const shown = new Set(placed.map((p) => p.mark));
    const back = list.flatMap((m) => {
      const p = held.get(m);
      return p && m.start > probe.mark.start && !shown.has(m) ? [p] : [];
    });
    for (const p of back) held.delete(p.mark);
    return [...placed, ...back];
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
