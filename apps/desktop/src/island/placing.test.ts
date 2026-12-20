import { describe, expect, it, vi } from "vitest";
import type { Mark } from "@/lib/marks/types";
import type { MarkBoxes } from "~/native";
import { placedFrom } from "./placing";

vi.mock("@/lib/keys", () => ({ isLinux: false }));

const mark = (start: number) => ({ start, end: start + 3, text: "teh", candidates: ["the"] }) as unknown as Mark;
const line = (top: number) => ({ left: 120, top, width: 30, height: 20 });
/** A box whose part on screen starts at y 200 and is 300 tall. */
const got = (boxes: MarkBoxes["boxes"]): MarkBoxes => ({
  frame: { left: 100, top: 200, width: 400, height: 300 },
  boxes,
  covers: [],
  more: false,
  view: 1,
});

describe("placedFrom", () => {
  it("leaves out a line scrolled wholly above or below the part on screen", () => {
    const [above, edge, inside, below] = [mark(0), mark(10), mark(20), mark(30)];
    const placed = placedFrom([above, edge, inside, below], got([[line(178)], [line(190)], [line(260)], [line(500)]]));
    // Above ends at 198, before the top: its underline would show with no word over it.
    expect(placed.map((p) => [p.mark.start, p.boxes[0].top])).toEqual([
      [10, -10],
      [20, 60],
    ]);
  });

  it("keeps the lines of a Mark still in sight and drops the rest", () => {
    const wrapped = mark(0);
    const placed = placedFrom([wrapped], got([[line(170), line(205)]]));
    expect(placed).toEqual([{ mark: wrapped, boxes: [{ left: 20, top: 5, width: 30, height: 20 }] }]);
  });

  it("keeps an unmeasured Mark as it was", () => {
    const m = mark(0);
    const was = { mark: m, boxes: [{ left: 1, top: 2, width: 3, height: 4 }] };
    expect(placedFrom([m], got([null]), [was])).toEqual([was]);
  });
});
