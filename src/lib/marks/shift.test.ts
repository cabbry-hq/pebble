import { describe, expect, it } from "vitest";
import { shiftMarks } from "./controller";
import type { Mark } from "./types";

const mark = (text: string, start: number): Mark => ({
  start,
  end: start + text.length,
  text,
  kind: "spelling",
  candidates: [],
});

describe("shiftMarks", () => {
  const before = "teh cat and teh dog";
  it("keeps Marks before an edit and moves Marks after it", () => {
    const marks = [mark("teh", 0), mark("teh", 12)];
    const after = "teh big cat and teh dog";
    expect(shiftMarks(marks, before, after).map((m) => [m.start, after.slice(m.start, m.end)])).toEqual([
      [0, "teh"],
      [16, "teh"],
    ]);
  });
  it("drops a Mark the edit touched", () => {
    expect(shiftMarks([mark("teh", 0), mark("teh", 12)], before, "the cat and teh dog").map((m) => m.start)).toEqual([
      12,
    ]);
  });
  it("keeps a Mark when a space or comma is typed against it", () => {
    expect(shiftMarks([mark("teh", 0), mark("teh", 4)], "teh teh", "teh, teh").map((m) => m.start)).toEqual([0, 5]);
    expect(shiftMarks([mark("teh", 1)], " teh", "  teh").map((m) => m.start)).toEqual([2]);
  });
  it("drops a Mark when typing right against it (the word changed)", () => {
    expect(shiftMarks([mark("teh", 0)], "teh cat", "tehs cat")).toEqual([]);
  });
});
