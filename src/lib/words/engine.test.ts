import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { editDistance, SortedWordSet, WordEngine } from "./engine";

let engine: WordEngine;
beforeAll(() => {
  const dir = path.resolve(__dirname, "../../../public/words");
  const ranked = fs.readFileSync(path.join(dir, "ranked.txt"), "utf8").split("\n");
  const known = new SortedWordSet(fs.readFileSync(path.join(dir, "known.txt"), "utf8"));
  engine = new WordEngine(ranked, known);
});

const top = (word: string, n = 3) =>
  engine
    .analyze(word)
    .candidates.slice(0, n)
    .map((c) => c.word);

describe("editDistance", () => {
  it("counts an adjacent swap as one edit", () => {
    expect(editDistance("freind", "friend", 2)).toBe(1);
  });
  it("stops past the limit", () => {
    expect(editDistance("abc", "xyzxyz", 2)).toBe(3);
  });
});

describe("WordEngine", () => {
  it("leaves known words alone", () => {
    for (const w of ["the", "Hello", "knowledge", "teacher's", "don't", "NASA", "camelCase"]) {
      expect(engine.analyze(w)).toMatchObject({ misspelled: false, candidates: [] });
    }
  });

  it.each([
    ["teh", "the"],
    ["thier", "their"],
    ["recieve", "receive"],
    ["becuase", "because"],
    ["definately", "definitely"],
    ["freind", "friend"],
    ["untill", "until"],
    ["tommorow", "tomorrow"],
    ["seperate", "separate"],
    ["wich", "which"],
    ["nolij", "knowledge"],
    ["dont", "don't"],
  ])("offers %s → %s among the first three", (typo, fix) => {
    expect(top(typo)).toContain(fix);
  });

  it.each([
    ["ins't", "isn't"],
    ["is'nt", "isn't"],
    ["does'nt", "doesn't"],
    ["dosen't", "doesn't"],
    ["would'nt", "wouldn't"],
    ["have'nt", "haven't"],
    ["didnt'", "didn't"],
  ])("offers the contraction for a misspelt %s first", (typo, fix) => {
    expect(top(typo, 1)).toEqual([fix]);
  });

  it("keeps the writer's capitalisation", () => {
    expect(top("Teh", 1)).toEqual(["The"]);
    expect(top("im", 1)).toEqual(["I'm"]);
    expect(top("Dont", 1)).toEqual(["Don't"]);
    expect(top("Is'nt", 1)).toEqual(["Isn't"]);
  });

  it("completes unfinished words", () => {
    const { candidates } = engine.analyze("beautif");
    expect(candidates.map((c) => c.word)).toContain("beautiful");
    expect(engine.analyze("environm").candidates.some((c) => c.kind === "completion")).toBe(true);
  });

  it("treats Personal Word List entries as known", () => {
    engine.setPersonalWords(["Injamul"]);
    expect(engine.analyze("Injamul").misspelled).toBe(false);
    engine.setPersonalWords([]);
  });

  it("is fast enough to run on every keystroke", () => {
    const t0 = performance.now();
    for (const w of ["becuase", "nolij", "recieve", "tommorow", "beautif"]) engine.analyze(w);
    expect((performance.now() - t0) / 5).toBeLessThan(16);
  });
});
