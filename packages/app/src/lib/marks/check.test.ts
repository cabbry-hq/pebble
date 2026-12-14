import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import type { LanguageEngine } from "@/lib/words/across";
import { SortedWordSet, WordEngine } from "@/lib/words/engine";
import { checkText } from "./check";
import { chooseLanguage, type Detection } from "./language";

let en: LanguageEngine;
beforeAll(() => {
  const dir = path.resolve(__dirname, "../../../public/words");
  const ranked = fs.readFileSync(path.join(dir, "ranked.txt"), "utf8").split("\n");
  const list = (name: string) => new SortedWordSet(fs.readFileSync(path.join(dir, `${name}.txt`), "utf8"));
  const known = list("known");
  en = { code: "en", engine: new WordEngine(ranked, known, { seen: list("seen") }) };
});

const english: Detection = { isReliable: true, languages: [{ language: "en", percentage: 97 }] };
const unsure: Detection = { isReliable: false, languages: [] };
const marked = async (text: string, detected = english) =>
  (await checkText(text, undefined, { engines: [en], detect: async () => detected })).marks.map((m) => m.text);

describe("spelling Marks", () => {
  it("marks misspelled words and offers corrections", async () => {
    const { marks } = await checkText("I recieve teh letter becuase of you.", undefined, {
      engines: [en],
      detect: async () => english,
    });
    expect(marks.map((m) => m.text)).toEqual(["recieve", "teh", "becuase"]);
    expect(marks[0].candidates[0].word).toBe("receive");
    expect(marks[2]).toMatchObject({ start: 21, end: 28, kind: "spelling" });
  });

  it("leaves names, codes, links and compounds alone", async () => {
    expect(
      await marked(
        "Ask Zorblax about the iPhone PR at https://exampel.com/foo or mail bob@exampel.com, see config.yamll, #launchday, @samm, v2beta, user_idd, e-mial and `fooo`.",
      ),
    ).toEqual([]);
  });

  it("checks a capitalised word at the start of a sentence", async () => {
    expect(await marked("Becuase it rained. Thier plan failed.")).toEqual(["Becuase", "Thier"]);
  });

  it("checks a capitalised word at the start of a line, whatever ends the line before", async () => {
    // Windows Notepad's text pattern ends each line with a bare carriage return.
    expect(await marked("It rained\rThsi time\r\nBecuase so\nThier plan")).toEqual(["Thsi", "Becuase", "Thier"]);
  });

  it("doesn't mark real words that look like a missing apostrophe", async () => {
    expect(await marked("She lets me in, but I cant stand it and he wont go. You dont know.")).toEqual(["dont"]);
  });

  it("marks nothing in a language with no pack", async () => {
    const spanish: Detection = { isReliable: true, languages: [{ language: "es", percentage: 95 }] };
    expect(await marked("Hola amigo, ¿cómo estás hoy?", spanish)).toEqual([]);
  });

  it("leaves text in a script no word list reads alone", async () => {
    expect(await marked("I said 日本語 and Привет to teh class.")).toEqual(["teh"]);
  });

  it("accepts the accented spelling of a word English knows", async () => {
    expect(await marked("A naïve résumé at the café, recieved.")).toEqual(["recieved"]);
  });

  it("checks against every language when the detector isn't sure", async () => {
    expect(await marked("teh cat", unsure)).toEqual(["teh"]);
  });

  it("checks grammar in English text too short for the detector to be sure of", async () => {
    const langs: string[] = [];
    const grammar = async (_: string, lang: string) => {
      langs.push(lang);
      return [];
    };
    const check = (text: string) => checkText(text, undefined, { engines: [en], detect: async () => unsure, grammar });
    expect((await check("Their is a problem.")).lang).toBe("en");
    expect(langs).toEqual(["en"]);
    // Not English enough: no grammar.
    await check("Hola amigo, ¿cómo estás hoy?");
    await check("teh cat");
    expect(langs).toEqual(["en"]);
  });

  it("drops a grammar Mark that overlaps a spelling Mark", async () => {
    const { marks } = await checkText("Their was alot.", undefined, {
      engines: [en],
      detect: async () => english,
      grammar: async () => [
        { start: 0, end: 5, text: "Their", kind: "grammar", candidates: [{ word: "There", kind: "grammar" }] },
        { start: 10, end: 14, text: "alot", kind: "grammar", candidates: [{ word: "a lot", kind: "grammar" }] },
      ],
    });
    expect(marks.map((m) => `${m.kind}:${m.text}`)).toEqual(["grammar:Their", "spelling:alot"]);
  });
});

it("keeps spelling Marks when the grammar check fails", async () => {
  const { marks } = await checkText("I recieve the letter.", "en", {
    engines: [en],
    detect: async () => english,
    grammar: async () => {
      throw new Error("no WebAssembly");
    },
  });
  expect(marks.map((m) => m.text)).toEqual(["recieve"]);
});

describe("chooseLanguage", () => {
  const sure = (language: string): Detection => ({ isReliable: true, languages: [{ language, percentage: 90 }] });
  it("follows a sure detector to an available language", () => {
    expect(chooseLanguage(sure("fr"), undefined, ["en", "fr"])).toEqual({ code: "fr", all: false });
    expect(chooseLanguage(sure("pt-BR"), undefined, ["en", "pt_br"])).toEqual({ code: "pt_br", all: false });
  });
  it("checks nothing in a language without a pack (free: anything but English)", () => {
    expect(chooseLanguage(sure("fr"), undefined, ["en"])).toEqual({ code: null, all: false });
  });
  it("falls back to the Field's lang, then to every language", () => {
    expect(chooseLanguage(unsure, "de-AT", ["en", "de"])).toEqual({ code: "de", all: false });
    expect(chooseLanguage(unsure, undefined, ["en", "de"])).toEqual({ code: null, all: true });
  });
});
