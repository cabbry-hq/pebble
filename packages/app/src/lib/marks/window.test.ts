import { describe, expect, it } from "vitest";
import { checkWindow } from "./window";

describe("checkWindow", () => {
  it("checks a short text whole", () => {
    expect(checkWindow("Hello world", 3, 100)).toEqual({ from: 0, text: "Hello world" });
  });

  it("leaves out the words cut at either edge", () => {
    const full = "alpha bravo charlie delta echo foxtrot golf";
    const { from, text } = checkWindow(full, 20, 16);
    expect(full.slice(from, from + text.length)).toBe(text);
    for (const word of text.trim().split(/\s+/)) expect(full.split(" ")).toContain(word);
    expect(text.length).toBeLessThanOrEqual(16);
  });

  it("keeps a word that ends right at an edge", () => {
    expect(checkWindow("aaaa bbbb cccc dddd", 0, 9)).toEqual({ from: 0, text: "aaaa bbbb" });
    expect(checkWindow("aaaa bbbb cccc dddd", 0, 7)).toEqual({ from: 0, text: "aaaa " });
  });

  it("checks about the caret in a very long field", () => {
    const full = "Paragraph ".repeat(5_000);
    const { from, text } = checkWindow(full, 30_000, 20_000);
    expect(from).toBeGreaterThan(0);
    expect(text.startsWith("Paragraph")).toBe(true);
    expect(text.trimEnd().endsWith("Paragraph")).toBe(true);
    expect(from % 10).toBe(0);
  });
});
