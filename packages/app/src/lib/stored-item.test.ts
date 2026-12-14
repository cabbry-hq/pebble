import { describe, expect, it } from "vitest";
import { sameValue } from "./stored-item";

describe("sameValue", () => {
  it("takes an object whose keys came back sorted (the desktop's settings file) for the one written", () => {
    const written = { paid: true, key: "K-1", checkedAt: 5, activation: { id: "a", label: "Pebble" } };
    const echoed = { activation: { label: "Pebble", id: "a" }, checkedAt: 5, key: "K-1", paid: true };
    expect(sameValue(echoed, written)).toBe(true);
    expect(sameValue([{ trigger: "sig", text: "Hi" }], [{ text: "Hi", trigger: "sig" }])).toBe(true);
  });

  it("keeps arrays in their order and tells values apart", () => {
    expect(sameValue(["a", "b"], ["b", "a"])).toBe(false);
    expect(sameValue({ a: 1 }, { a: 2 })).toBe(false);
    expect(sameValue(undefined, null)).toBe(false);
    expect(sameValue(undefined, undefined)).toBe(true);
  });
});
