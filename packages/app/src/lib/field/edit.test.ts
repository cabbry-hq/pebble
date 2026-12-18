import { describe, expect, it } from "vitest";
import { markTakesSpace } from "./edit";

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
