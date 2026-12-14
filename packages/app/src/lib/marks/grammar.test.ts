import { beforeAll, describe, expect, it } from "vitest";
import { useNodeHost } from "@/test/node-host";
import { grammarMarks } from "./grammar";
import { CORRECT } from "./grammar-corpus";

// Loading Harper's WebAssembly takes a few seconds.
beforeAll(async () => {
  useNodeHost();
  await grammarMarks("Warm up.");
}, 60_000);

/** Applies a Mark's first fix the way the Island does: replace start–end. */
const fixed = (text: string, m: { start: number; end: number; candidates: { word: string }[] }) =>
  text.slice(0, m.start) + m.candidates[0].word + text.slice(m.end);

describe("grammar Marks in text with astral characters", () => {
  it("marks the slip itself after emoji", async () => {
    const text = "😀😀 Their is a problem.";
    const [m] = await grammarMarks(text);
    expect(m).toMatchObject({ start: 5, end: 10, text: "Their" });
    expect(text.slice(m.start, m.end)).toBe(m.text);
    expect(fixed(text, m)).toBe("😀😀 There is a problem.");
  });

  it("marks the slip after CJK and combining marks", async () => {
    for (const before of ["日本語 ", "e\u0301 " /* e + combining acute */, "👩‍👩‍👧 ", "𝒜 "]) {
      const text = `${before}Their is a problem.`;
      const marks = await grammarMarks(text);
      expect(marks.length).toBeGreaterThan(0);
      for (const m of marks) expect(text.slice(m.start, m.end)).toBe(m.text);
      expect(marks[0].text).toBe("Their");
      expect(fixed(text, marks[0])).toBe(`${before}There is a problem.`);
    }
  });
});

describe("grammar Marks on everyday writing", () => {
  it("marks nothing in correct sentences", async () => {
    const flagged: string[] = [];
    for (const sentence of CORRECT) {
      for (const m of await grammarMarks(sentence)) flagged.push(`${sentence} → "${m.text}" (${m.label})`);
    }
    expect(flagged).toEqual([]);
  });

  it("still marks the slips those rules are for", async () => {
    const first = async (text: string) => (await grammarMarks(text))[0]?.candidates[0]?.word;
    expect(await first("I like there house.")).toBe("their");
    expect(await first("They forgot there keys.")).toBe("their");
    expect(await first("Their is a problem.")).toBe("There");
  });
});
