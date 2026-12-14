import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { editDistance, setKeyboardLayout, SortedWordSet, WordEngine } from "./engine";

let engine: WordEngine;
beforeAll(() => {
  const dir = path.resolve(__dirname, "../../../public/words");
  const ranked = fs.readFileSync(path.join(dir, "ranked.txt"), "utf8").split("\n");
  const list = (name: string) => new SortedWordSet(fs.readFileSync(path.join(dir, `${name}.txt`), "utf8"));
  const known = list("known");
  engine = new WordEngine(ranked, known, { seen: list("seen") });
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
  it("charges less for a neighbouring key, on the writer's layout", () => {
    expect(editDistance("matwd", "mated", 2)).toBeLessThan(1);
    expect(editDistance("matqd", "mated", 2)).toBe(1);
    setKeyboardLayout(["azertyuiop", "qsdfghjklm", "wxcvbn,;:!"]);
    try {
      expect(editDistance("matwd", "mated", 2)).toBe(1);
      expect(editDistance("matzd", "mated", 2)).toBeLessThan(1);
    } finally {
      setKeyboardLayout(undefined);
    }
  });
  it("falls back to QWERTY for a layout without Latin letters", () => {
    setKeyboardLayout(["йцукенгшщз", "фывапролдж", "ячсмитьбю."]);
    expect(editDistance("matwd", "mated", 2)).toBeLessThan(1);
    setKeyboardLayout(undefined);
  });
});

describe("SortedWordSet.near", () => {
  it("finds exactly the words a full scan finds", () => {
    const dir = path.resolve(__dirname, "../../../public/words");
    const words = [...new Set(fs.readFileSync(path.join(dir, "ranked.txt"), "utf8").split("\n"))]
      .filter(Boolean)
      .sort();
    const set = new SortedWordSet(words.join("\n"));
    for (const q of ["thier", "nolij", "becuase", "a", "zzzzzzzz", "recieve", "abcdefghijklmnopqrstuvwxyz"]) {
      const got = new Map<string, number>();
      set.near(q, 2, (i, d) => got.set(set.at(i), d));
      const want = new Map<string, number>();
      for (const w of words) {
        const d = editDistance(q, w, 2);
        if (d <= 2) want.set(w, d);
      }
      expect(got).toEqual(want);
    }
  });
});

describe("WordEngine", () => {
  it("leaves known words alone", () => {
    for (const w of ["the", "Hello", "knowledge", "teacher's", "don't", "I'll", "we’re", "NASA", "camelCase"]) {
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

  it("offers a rare word when it's clearly the closest", () => {
    expect(top("gamet", 4)).toContain("gamut");
  });

  it("puts the word one slipped key away first", () => {
    expect(top("matwd", 1)).toEqual(["mated"]);
  });

  it.each([
    ["findout", "find out"],
    ["alot", "a lot"],
    ["infront", "in front"],
    ["wouldbe", "would be"],
    ["Alot", "A lot"],
  ])("splits %s into %s first", (typo, fix) => {
    expect(top(typo, 1)).toEqual([fix]);
  });

  it("finishes a half-typed word before splitting it", () => {
    expect(top("beautif", 1)).toEqual(["beautiful"]);
  });

  it("doesn't split into contraction pieces or rare short words", () => {
    expect(top("charmain", 4)).not.toContain("charm ain");
    expect(top("unplease", 4)).not.toContain("un please");
  });

  it("drops sound-alikes far off in spelling", () => {
    const got = top("findout", 4);
    for (const far of ["wanted", "wounded", "fainted", "founded"]) expect(got).not.toContain(far);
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

  it("puts a common word that starts with every letter typed before a guessed slip", () => {
    expect(top("occas", 1)).toEqual(["occasion"]);
    expect(top("occasi", 1)).toEqual(["occasion"]);
    expect(top("tomor", 1)).toEqual(["tomorrow"]);
    expect(engine.analyze("occas").candidates[0].kind).toBe("completion");
  });

  it("still gives a far more common slip first", () => {
    expect(top("teh", 1)).toEqual(["the"]);
    expect(top("thier", 1)).toEqual(["their"]);
    expect(top("wich", 1)).toEqual(["which"]);
    expect(top("becaus", 1)).toEqual(["because"]);
  });

  it("treats Personal Word List entries as known", () => {
    engine.setPersonalWords(["Injamul"]);
    expect(engine.analyze("Injamul").misspelled).toBe(false);
    engine.setPersonalWords([]);
  });

  it("knows everyday words the word lists' sources lack", () => {
    const words =
      "apps emoji emojis wifi covid meme selfie gif gifs lol btw thx pls signup checkbox dropdown onboarding timezone Instagram Bitcoin";
    expect(words.split(" ").filter((w) => engine.analyze(w).misspelled)).toEqual([]);
  });

  it("knows plurals of common nouns and personal words, not slips that look like them", () => {
    engine.setPersonalWords(["Pebblify", "Zorblax"]);
    expect(["apps", "Pebblifies", "Zorblaxes"].filter((w) => engine.analyze(w).misspelled)).toEqual([]);
    engine.setPersonalWords([]);
    const slips = ["thes", "ands", "whichs", "potatos", "dishs", "ponys", "cheapests", "lawers"];
    expect(slips.filter((w) => !engine.analyze(w).misspelled)).toEqual([]);
  });

  it("offers a personal name with its own capitals", () => {
    engine.setPersonalWords(["Pebblify", "McAllister"]);
    expect(top("pebblfy", 1)).toEqual(["Pebblify"]);
    expect(top("mcalister", 1)).toEqual(["McAllister"]);
    engine.setPersonalWords(["paris"]);
    expect(top("Pariss", 1)).toEqual(["Paris"]);
    engine.setPersonalWords([]);
  });

  it("is fast enough to run on every keystroke", () => {
    const t0 = performance.now();
    for (const w of ["becuase", "nolij", "recieve", "tommorow", "beautif"]) engine.analyze(w);
    expect((performance.now() - t0) / 5).toBeLessThan(16);
  });
});
