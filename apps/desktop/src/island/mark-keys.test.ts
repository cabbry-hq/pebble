import { describe, expect, it, vi } from "vitest";
import type { Mark } from "@/lib/marks/types";
import type { NativeField } from "~/native";
import { changesLines, linesDown, movedDown, scrolledUnder, shiftMarks } from "./mark-keys";

vi.mock("@/lib/keys", () => ({ isLinux: true }));

const field = (before: string, after: string, length: number): NativeField => ({
  app: "app",
  appName: "App",
  title: "t",
  before,
  after,
  anchor: null,
  caret: null,
  offset: before.length,
  length,
});

describe("changesLines", () => {
  it("is false for a letter typed", () => {
    expect(changesLines(field("I recieve", " it", 12), field("I recieve ", " it", 13))).toBe(false);
  });
  it("is true for Enter", () => {
    expect(changesLines(field("one", " two", 7), field("one\n", " two", 8))).toBe(true);
  });
  it("is true for a Backspace that joins two lines", () => {
    expect(changesLines(field("one\n", "two", 7), field("one", "two", 6))).toBe(true);
  });
  it("is true for a Delete that joins two lines", () => {
    expect(changesLines(field("one", "\ntwo", 7), field("one", "two", 6))).toBe(true);
  });
  it("is false for a Backspace within a line", () => {
    expect(changesLines(field("one\ntwo", "", 7), field("one\ntw", "", 6))).toBe(false);
  });
  it("is true for a paste longer than what's seen", () => {
    expect(changesLines(field("a", "", 1), field("a" + "x".repeat(40), "", 41))).toBe(true);
  });
  it("is true when the box doesn't say its length", () => {
    expect(changesLines(field("a", "", 1), { ...field("ab", "", 2), length: null })).toBe(true);
  });
});

describe("scrolledUnder", () => {
  const at = (top: number, offset: number | null = 4) => ({
    ...field("abcd", "", 10),
    offset,
    caret: { left: 40, top, height: 18 },
  });
  it("is true when the caret stayed in the text but moved on screen", () => {
    expect(scrolledUnder(at(100), at(60))).toBe(true);
  });
  it("is false when the caret moved in the text", () => {
    expect(scrolledUnder(at(100), at(60, 5))).toBe(false);
  });
  it("is false when the caret stayed put", () => {
    expect(scrolledUnder(at(100), at(100.4))).toBe(false);
  });
  it("is false when either read has no caret", () => {
    expect(scrolledUnder({ ...at(100), caret: null }, at(60))).toBe(false);
    expect(scrolledUnder(at(100), { ...at(60), caret: null })).toBe(false);
  });
});

describe("shiftMarks", () => {
  const mark = (start: number) => ({ start, end: start + 3, text: "teh", candidates: ["the"] }) as unknown as Mark;
  const box = (offset: number, length: number) => ({ ...field("", "", length), offset });

  it("moves the Marks after a letter typed, and keeps those before it", () => {
    const [a, b] = [mark(2), mark(20)];
    const { kept, moved } = shiftMarks([a, b], new Set(), box(10, 30), box(11, 31));
    expect(kept).toEqual([a, b]);
    expect([...moved]).toEqual([b]);
    expect([a.start, b.start]).toEqual([2, 21]);
  });

  it("places a letter typed after a caret jump the reads missed at the new caret", () => {
    // End took the caret from 5 to 30 while the text was out of date; then a key.
    const [a, b] = [mark(10), mark(20)];
    const { kept, moved } = shiftMarks([a, b], new Set(), box(5, 30), box(31, 31));
    expect(kept).toEqual([a, b]);
    expect(moved.size).toBe(0);
    expect([a.start, b.start]).toEqual([10, 20]);
  });

  it("drops the Mark a Backspace touched and moves those after it back", () => {
    const [a, b] = [mark(8), mark(20)];
    const { kept, moved } = shiftMarks([a, b], new Set(), box(10, 30), box(9, 29));
    expect(kept).toEqual([b]);
    expect([...moved]).toEqual([b]);
    expect(b.start).toBe(19);
  });

  it("takes a Delete after a caret move the reads missed to start at the caret", () => {
    // "ab ab ab ab": the caret was read at 2, moved to 6 unread, and Delete took the "a" there.
    const ab = (start: number) => ({ start, end: start + 2, text: "ab", candidates: ["a"] }) as unknown as Mark;
    const [a, b] = [ab(0), ab(9)];
    const ignored = new Set(["6:ab", "9:ab"]);
    const { kept, moved } = shiftMarks([a, b], ignored, box(2, 11), box(6, 10));
    expect(kept).toEqual([a, b]);
    expect([...moved]).toEqual([b]);
    expect([a.start, b.start]).toEqual([0, 8]);
    expect([...ignored]).toEqual(["8:ab"]);
  });
});

describe("linesDown", () => {
  const frame = { left: 100, top: 200, width: 400, height: 300 };
  const at = (top: number, before: string, length: number): NativeField => ({
    ...field(before, "", length),
    caret: { left: 120, top, height: 18 },
  });
  const mark = (start: number) => ({ start, end: start + 3, text: "teh" }) as unknown as Mark;
  const [same, below] = [mark(8), mark(20)];
  const placed = [
    { mark: same, boxes: [{ left: 60, top: 20, width: 30, height: 18 }] },
    { mark: below, boxes: [{ left: 10, top: 44, width: 30, height: 18 }] },
  ];

  it("moves the Marks on the lines below an Enter down as far as the caret went", () => {
    // The caret's line is 220 to 238 on screen: 20 to 38 in the box.
    const down = linesDown(at(220, "one", 30), at(244, "one\n", 31), frame);
    expect(down?.dy).toBe(24);
    const got = movedDown(placed, new Set([same, below]), down);
    expect([...got!.held]).toEqual([below]);
    expect(got!.placed[1].boxes[0].top).toBe(68);
    expect(got!.placed[0]).toBe(placed[0]);
  });

  it("can't tell when the edit took text, or the caret didn't go down (the box scrolled)", () => {
    expect(linesDown(at(220, "one\n", 31), at(244, "one", 30), frame)).toBeNull();
    expect(linesDown(at(220, "one", 30), at(220, "one\n", 31), frame)).toBeNull();
  });
});
