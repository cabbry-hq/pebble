import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import type { Mark } from "../types";
import { mergeGrammar, ModelChecker } from "./checker";
import { EnglishReader, type EnglishLabels } from "./decode";
import { nodeRun } from "./test-run";
import { WordPiece } from "./tokenizer";

const dir = "public/grammar/en";
const labels = JSON.parse(readFileSync(`${dir}/labels.json`, "utf8")) as EnglishLabels;
const vocab = readFileSync(`${dir}/vocab.txt`, "utf8");

describe("WordPiece", () => {
  test("pieces keep their source spans", () => {
    const tok = new WordPiece(vocab, 96);
    const text = "Their going, aren't they?";
    const { ids, offsets } = tok.encode(text);
    expect(ids.length).toBe(offsets.length);
    const spans = offsets.slice(1, -1).map(([s, e]) => text.slice(s, e));
    expect(spans).toEqual(["Their", "going", ",", "aren", "'", "t", "they", "?"]);
  });
});

describe("the English model", () => {
  let checker: ModelChecker;
  let runs = 0;
  beforeAll(async () => {
    const run = await nodeRun("en", () => runs++);
    checker = new ModelChecker(new WordPiece(vocab, labels.max_len), new EnglishReader(labels), run, "en");
  });

  const fixes = async (text: string) =>
    (await checker.marks(text)).map((m) => [text.slice(m.start, m.end), m.candidates[0].word, m.label]);

  test("finds mixed-up words and verbs that don't match, at their place in the whole text", async () => {
    const text = "We got here early. She is taller then her brother. The list of items are on the table.";
    expect(await fixes(text)).toEqual([
      ["then", "than", "Wrong word"],
      ["are", "is", "Verb form"],
    ]);
  });

  test.each([
    ["Your going to love this place.", "Your", "You're"],
    ["I can't decide weather to go or not.", "weather", "whether"],
    ["The effect of the new rules were obvious.", "were", "was"],
    ["Its been a long day.", "Its", "It's"],
    ["There dog barked all night.", "There", "Their"],
    ["The results of the study shows a clear trend.", "shows", "show"],
  ])("%s", async (text, wrong, right) => {
    expect((await fixes(text)).map(([w, r]) => [w, r])).toEqual([[wrong, right]]);
  });

  test.each([
    "The weather was nice, so we went outside.",
    "He accepted everyone except me.",
    "It was quite quiet in the library.",
    "The team are playing well tonight.",
  ])("leaves alone: %s", async (text) => {
    expect(await fixes(text)).toEqual([]);
  });

  test("a curly apostrophe stays curly in the fix", async () => {
    expect(await fixes("I’m sure its fine, your the best.")).toEqual([
      ["its", "it’s", "Wrong word"],
      ["your", "you’re", "Wrong word"],
    ]);
  });

  test("runs only for sentences it hasn't seen that hold a word it has a say about", async () => {
    const before = runs;
    await checker.marks("Nothing here at all. He was taller then me.");
    await checker.marks("Nothing here at all. He was taller then me. A new one is here.");
    // The first sentence has no such word; the second is cached; "is" in the third is new.
    expect(runs - before).toBe(2);
  });
});

describe("mergeGrammar", () => {
  const mark = (start: number, end: number, label: string): Mark => ({
    start,
    end,
    text: "",
    kind: "grammar",
    candidates: [],
    label,
  });
  test("Harper's Mark wins where both cover the same words", () => {
    const merged = mergeGrammar([mark(10, 15, "harper")], [mark(0, 4, "model"), mark(12, 14, "model")]);
    expect(merged.map((m) => [m.start, m.label])).toEqual([
      [0, "model"],
      [10, "harper"],
    ]);
  });
});
