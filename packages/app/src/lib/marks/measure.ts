import { textControlSpanBoxes, type FieldBox } from "@/lib/field/caret";
import { drawnField } from "@/lib/field/drawn";
import type { PlacedMark } from "./layer";
import { rangeOf, type FieldText } from "./text";
import type { Mark } from "./types";

/** Each Mark's boxes, in the Field's own coordinates. */
export function measure(el: HTMLElement, ft: FieldText, marks: Mark[]): PlacedMark[] {
  if (!marks.length) return [];
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const boxes = textControlSpanBoxes(el, marks);
    return marks.map((mark, i) => ({ mark, boxes: boxes[i] ?? [] }));
  }
  const drawn = drawnField(el);
  if (drawn) {
    const boxes = drawn.boxes(marks);
    return marks.map((mark, i) => ({ mark, boxes: boxes[i] ?? [] }));
  }
  const r = el.getBoundingClientRect();
  return marks.map((mark) => {
    const range = rangeOf(ft, mark.start, mark.end);
    const boxes: FieldBox[] = [];
    for (const b of range?.getClientRects() ?? []) {
      if (!b.width) continue;
      const box = {
        left: b.left - r.left + el.scrollLeft,
        top: b.top - r.top + el.scrollTop,
        width: b.width,
        height: b.height,
      };
      // Inline formatting splits a word into touching rects: one line, one box.
      const last = boxes[boxes.length - 1];
      if (last && Math.abs(last.top - box.top) < 2 && box.left - (last.left + last.width) < 1)
        last.width = box.left + box.width - last.left;
      else boxes.push(box);
    }
    return { mark, boxes };
  });
}
