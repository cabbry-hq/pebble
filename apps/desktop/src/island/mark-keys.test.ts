import { describe, expect, it, vi } from "vitest";
import type { NativeField } from "~/native";
import { changesLines, scrolledUnder } from "./mark-keys";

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
