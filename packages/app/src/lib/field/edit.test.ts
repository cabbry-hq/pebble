import { describe, expect, it } from "vitest";
import { blank, markTakesSpace } from "./edit";

describe("markTakesSpace", () => {
  it("types the space after the word being written", () => {
    expect(markTakesSpace(true, "")).toBe(true);
    expect(markTakesSpace(true, "\n")).toBe(true);
    expect(markTakesSpace(true, " next paragraph")).toBe(true);
  });

  it("types none where the line goes on", () => {
    expect(markTakesSpace(true, ",")).toBe(false);
    expect(markTakesSpace(true, " the")).toBe(false);
    expect(markTakesSpace(true, " the")).toBe(false);
    expect(markTakesSpace(true, "\tthe")).toBe(false);
  });

  it("types none with the caret inside the Mark", () => {
    expect(markTakesSpace(false, "ve the")).toBe(false);
    expect(markTakesSpace(false, "")).toBe(false);
  });
});

describe("blank", () => {
  it("finds nothing to rewrite in what editors leave for chips, images and empty paragraphs", () => {
    expect(blank("")).toBe(true);
    expect(blank(" \n\t")).toBe(true);
    expect(blank("\uFFFC\n \n")).toBe(true);
    expect(blank("\u200B\uFEFF")).toBe(true);
  });

  it("finds text beside them", () => {
    expect(blank("\uFFFC hi")).toBe(false);
    expect(blank("a")).toBe(false);
  });
});
