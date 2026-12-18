import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlacedMark } from "@/lib/marks/layer";
import type { Mark } from "@/lib/marks/types";
import { createShifted, HOLD_MS } from "./shifted";

const mark = (start: number) => ({ start, end: start + 3, text: "teh", candidates: ["the"] }) as unknown as Mark;
const at = (m: Mark, left: number, top: number): PlacedMark => ({
  mark: m,
  boxes: [{ left, top, width: 30, height: 18 }],
});
const tops = (placed: PlacedMark[]) => placed.map((p) => [p.mark.start, p.boxes[0].left, p.boxes[0].top]);

describe("createShifted", () => {
  const [a, b, c] = [mark(10), mark(50), mark(90)];
  const shown = [at(a, 0, 0), at(b, 100, 20), at(c, 0, 40)];
  let expired: ReturnType<typeof vi.fn<() => void>>;
  let shifted: ReturnType<typeof createShifted>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(0);
    expired = vi.fn<() => void>();
    shifted = createShifted(expired);
    shifted.hold(shown, new Set([b, c]), 7, 0);
  });
  afterEach(() => vi.useRealTimers());

  it("holds the Marks an edit moved, as unconfirmed", () => {
    expect([a, b, c].map(shifted.holds)).toEqual([false, true, true]);
  });

  it("takes every Mark measured as measured", () => {
    const got = [at(a, 0, 0), at(b, 108, 20), at(c, 0, 40)];
    expect(tops(shifted.restore(new Set([a, b, c]), got, 7, 10))).toEqual(tops(got));
    expect(shifted.holds(b) || shifted.holds(c)).toBe(false);
  });

  it("keeps one unmeasured where it was when the text past the edit didn't move", () => {
    const got = shifted.restore(new Set([a, b]), [at(a, 0, 0), at(b, 100, 20), at(c, 0, 40)], 7, 10);
    expect(tops(got)).toEqual([
      [10, 0, 0],
      [50, 100, 20],
      [90, 0, 40],
    ]);
    expect(shifted.holds(c)).toBe(false);
  });

  it("keeps one unmeasured on show, still unconfirmed, when the one before it only moved along its line", () => {
    const got = shifted.restore(new Set([a, b]), [at(a, 0, 0), at(b, 108, 20), at(c, 0, 40)], 7, 10);
    expect(tops(got)).toEqual([
      [10, 0, 0],
      [50, 108, 20],
      [90, 0, 40],
    ]);
    expect(shifted.holds(c)).toBe(true);
  });

  it("hides one unmeasured past a Mark that moved to another line (a wrap)", () => {
    const got = shifted.restore(new Set([a, b]), [at(a, 0, 0), at(b, 0, 40), at(c, 0, 40)], 7, 10);
    expect(tops(got)).toEqual([
      [10, 0, 0],
      [50, 0, 40],
    ]);
  });

  it("drops what it holds when the text scrolled", () => {
    const got = [at(a, 0, 100)];
    expect(shifted.restore(new Set([a]), got, 8, 10)).toBe(got);
    expect(shifted.holds(b)).toBe(false);
  });

  it("hides the ones not measured again in time, and says so when the time is up", () => {
    expect(shifted.expire(shown, HOLD_MS - 1)).toBe(shown);
    expect(tops(shifted.expire(shown, HOLD_MS))).toEqual([[10, 0, 0]]);
    vi.advanceTimersByTime(HOLD_MS);
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("counts the time from the first edit that moved a Mark, so a burst of keys doesn't keep it forever", () => {
    shifted.hold(shown, new Set([b, c]), 7, HOLD_MS - 10);
    expect(tops(shifted.expire(shown, HOLD_MS))).toEqual([[10, 0, 0]]);
  });

  it("says so HOLD_MS after the first edit that moved them, however many keys follow", () => {
    for (const t of [100, 200]) {
      vi.advanceTimersByTime(100);
      shifted.hold(shown, new Set([b, c]), 7, t);
    }
    vi.advanceTimersByTime(HOLD_MS - 200);
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it("says so again for a Mark held later, once its own time is up", () => {
    expired.mockImplementation(() => void shifted.expire(shown));
    vi.advanceTimersByTime(200);
    shifted.hold(shown, new Set([a]), 7, 200);
    vi.advanceTimersByTime(100);
    expect(expired).toHaveBeenCalledTimes(1);
    expect(shifted.holds(a)).toBe(true);
    vi.advanceTimersByTime(200);
    expect(expired).toHaveBeenCalledTimes(2);
    expect(shifted.holds(a)).toBe(false);
  });

  it("forgets everything on clear", () => {
    shifted.clear();
    expect(shifted.holds(b)).toBe(false);
    vi.advanceTimersByTime(HOLD_MS);
    expect(expired).not.toHaveBeenCalled();
  });

  it("waits out the rest when its timer wakes before the clock says the time is up", () => {
    // The timer runs on its own clock: here it wakes 1 ms short of the one Marks are timed by.
    const said: number[] = [];
    expired.mockImplementation(() => void said.push(Date.now()));
    vi.setSystemTime(-1);
    vi.advanceTimersByTime(HOLD_MS);
    expect(said).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(said).toEqual([HOLD_MS]);
  });
});
