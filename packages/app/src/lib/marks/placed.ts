import type { CaretRect } from "@/lib/field/caret";
import type { PlacedMark } from "./layer";
import type { Mark } from "./types";

// Where placed Marks are on screen: their boxes are kept against the Field's
// content, so each read adds the Field's box less its scroll.

/** Under the Mark's first line, in the viewport: where the Island points. */
export function anchorOf(el: HTMLElement, placed: PlacedMark[], mark: Mark): CaretRect | null {
  const box = placed.find((p) => p.mark === mark)?.boxes[0];
  if (!box) return null;
  const r = el.getBoundingClientRect();
  return { left: r.left - el.scrollLeft + box.left, top: r.top - el.scrollTop + box.top, height: box.height };
}

/** The Mark under the viewport point (x, y), with a little slack below each line. */
export function hitTest(el: HTMLElement, placed: PlacedMark[], x: number, y: number): Mark | null {
  const r = el.getBoundingClientRect();
  if (x < r.left || x > r.right || y < r.top || y > r.bottom + 4) return null;
  const ox = r.left - el.scrollLeft;
  const oy = r.top - el.scrollTop;
  for (const { mark, boxes } of placed)
    for (const b of boxes)
      if (x >= ox + b.left && x <= ox + b.left + b.width && y >= oy + b.top && y <= oy + b.top + b.height + 3)
        return mark;
  return null;
}
