import { describe, expect, it } from "vitest";
import { dismissedKey, shiftDismissed } from "./dismissed";

describe("shiftDismissed", () => {
  const keys = () => new Set([dismissedKey({ start: 2, text: "teh" }), dismissedKey({ start: 20, text: "pakage" })]);

  it("moves a dismissal after the edit with its words", () => {
    // "Hi " typed at 10.
    const k = keys();
    shiftDismissed(k, 10, 10, 3);
    expect([...k]).toEqual(["2:teh", "23:pakage"]);
  });

  it("keeps a dismissal before the edit where it is", () => {
    // Four characters deleted from 12.
    const k = keys();
    shiftDismissed(k, 12, 16, -4);
    expect([...k]).toEqual(["2:teh", "16:pakage"]);
  });

  it("forgets a dismissal the edit touched", () => {
    const k = keys();
    shiftDismissed(k, 3, 3, 1);
    expect([...k]).toEqual(["21:pakage"]);
  });
});
