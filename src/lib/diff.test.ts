import { describe, expect, it } from "vitest";
import { diffWords } from "./diff";

const changed = (a: string, b: string) =>
  diffWords(a, b)
    .filter((p) => p.changed)
    .map((p) => p.text);

describe("diffWords", () => {
  it("rebuilds the new text exactly", () => {
    const next = "I really want to go there tomorrow.";
    expect(
      diffWords("i relly want to go their", next)
        .map((p) => p.text)
        .join(""),
    ).toBe(next);
  });
  it("marks only the words that changed", () => {
    expect(changed("i relly want to go their", "I really want to go there")).toEqual(["I really", "there"]);
  });
  it("does not highlight added punctuation alone", () => {
    expect(changed("see you soon", "see you soon.")).toEqual([]);
  });
  it("treats curly and straight apostrophes as the same", () => {
    expect(changed("I'm not sure", "I’m not sure")).toEqual([]);
  });
  it("marks nothing when the text is unchanged", () => {
    expect(changed("same words here", "same words here")).toEqual([]);
  });
});
