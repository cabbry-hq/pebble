import { describe, expect, it } from "vitest";
import type { NativeField } from "~/native";
import { changesLines } from "./mark-keys";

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
