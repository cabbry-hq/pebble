import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { LanguageEngine } from "@/lib/words/across";
import { SortedWordSet, WordEngine } from "@/lib/words/engine";
import { checkText } from "./check";
import { chooseLanguage, wordsDetection } from "./language";
import type { Mark } from "./types";

let en: LanguageEngine;
const SPANISH = "no me hola como estas amigo el la de que y en los por una para con su muy bien gracias mañana".split(
  " ",
);
const es: LanguageEngine = {
  code: "es",
  engine: new WordEngine(SPANISH, new SortedWordSet([...SPANISH].sort().join("\n")), { english: false }),
};
beforeAll(() => {
  const dir = path.resolve(__dirname, "../../../public/words");
  const ranked = fs.readFileSync(path.join(dir, "ranked.txt"), "utf8").split("\n");
  const list = (name: string) => new SortedWordSet(fs.readFileSync(path.join(dir, `${name}.txt`), "utf8"));
  en = { code: "en", engine: new WordEngine(ranked, list("known"), { seen: list("seen") }) };
});

const choose = (text: string, engines: LanguageEngine[]) =>
  chooseLanguage(
    wordsDetection(text, engines),
    undefined,
    engines.map((e) => e.code),
  );

describe("wordsDetection, the desktop's detector", () => {
  it("is sure of English when most words are English", () => {
    expect(choose("Their is a problem with he go there.", [en])).toEqual({ code: "en", all: false });
    expect(choose("This sentnce has a few tyops in it", [en])).toEqual({ code: "en", all: false });
  });

  it("isn't sure of a text whose words it mostly doesn't know", () => {
    expect(choose("Hallo, wie geht es dir heute Abend", [en])).toEqual({ code: null, all: true });
  });

  it("isn't sure of a single word", () => {
    expect(wordsDetection("hello", [en]).isReliable).toBe(false);
    expect(wordsDetection("", [en]).isReliable).toBe(false);
  });

  it("tells a pack's language from English", () => {
    expect(choose("Hola amigo, como estas? Muy bien, gracias.", [en, es])).toEqual({ code: "es", all: false });
    expect(choose("Hello friend, how are you doing today?", [en, es])).toEqual({ code: "en", all: false });
  });

  it("isn't sure when both know the words", () => {
    expect(choose("no me", [en, es])).toEqual({ code: null, all: true });
  });
});

describe("grammar with no detector of the platform's own", () => {
  const slip: Mark = { start: 0, end: 5, text: "Their", kind: "grammar", candidates: [] };
  const check = (text: string, engines: LanguageEngine[]) => {
    const asked: string[] = [];
    return checkText(text, undefined, {
      engines,
      detect: async (t) => wordsDetection(t, engines),
      grammar: async (_, lang) => {
        asked.push(lang);
        return [slip];
      },
    }).then((result) => ({ ...result, asked }));
  };

  it("checks English grammar in English text", async () => {
    const result = await check("Their is a cat.", [en]);
    expect(result.asked).toEqual(["en"]);
    expect(result.lang).toBe("en");
    expect(result.marks).toContainEqual(slip);
  });

  it("checks no grammar in text it can't place", async () => {
    expect((await check("Hallo, wie geht es dir heute Abend", [en])).asked).toEqual([]);
  });
});
