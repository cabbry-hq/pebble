import { analyzeAcross, type LanguageEngine } from "@/lib/words/across";
import { chooseLanguage, type Detection } from "./language";
import { spellingMarks } from "./spelling";
import type { Mark, MarksResult } from "./types";

/**
 * Real words the Candidate engine treats as a missing apostrophe ("cant" →
 * "can't"). Offered as Candidates they help; Marked, "he lets me" would be wrong.
 */
const REAL_WITHOUT_APOSTROPHE = new Set(["cant", "wont", "lets"]);

export interface CheckDeps {
  /** English first, then the Pro packs installed. */
  engines: LanguageEngine[];
  detect: (text: string) => Promise<Detection>;
  /** Grammar Marks for text in `lang` ("en", "es"…), none for a language it can't check; absent when grammar is off. */
  grammar?: (text: string, lang: string) => Promise<Mark[]>;
}

/**
 * Every Mark for `text`: spelling in the language it's written in, and
 * grammar where that language has a check. `hint` is the Field's `lang` attribute, if it has one.
 */
export async function checkText(text: string, hint: string | undefined, deps: CheckDeps): Promise<MarksResult> {
  const available = deps.engines.map((e) => e.code);
  let choice = chooseLanguage(await deps.detect(text), hint, available);
  // Short text leaves the detector unsure: text English reads as its own is English, grammar included.
  if (choice.all && looksEnglish(text, deps.engines)) choice = { code: "en", all: false };
  const used = choice.code ? deps.engines.filter((e) => e.code === choice.code) : choice.all ? deps.engines : [];
  if (!used.length) return { lang: null, marks: [] };
  const english = used.find((e) => e.code === "en");
  const misspelled = (word: string) =>
    !(english && REAL_WITHOUT_APOSTROPHE.has(word.toLowerCase())) &&
    used.every((e) => !e.engine.isKnown(word)) &&
    !(english && knownWithoutAccents(word, english.engine));
  const spelling = spellingMarks(text, misspelled);
  const fixes = new Map<string, Mark["candidates"]>();
  for (const m of spelling) {
    let list = fixes.get(m.text);
    if (!list) {
      list = analyzeAcross(m.text, used, choice.code ?? "en").candidates.filter((c) => c.kind === "correction");
      fixes.set(m.text, list);
    }
    m.candidates = list;
  }
  // A grammar check that fails (Harper's WebAssembly not loaded yet, the worker
  // stopping mid-fetch) costs only the grammar Marks; spelling still shows.
  const grammar = choice.code && deps.grammar ? await deps.grammar(text, choice.code).catch(() => []) : [];
  // Where both speak about the same words, the spelling Mark wins: it's the
  // one with phonetic Candidates.
  const marks = [...spelling, ...grammar.filter((g) => !spelling.some((s) => g.start < s.end && g.end > s.start))];
  marks.sort((a, b) => a.start - b.start || a.end - b.end);
  return { lang: choice.code ?? (english ? "en" : null), marks };
}

/**
 * English writes some borrowed words with their accents or without (café,
 * naïve, résumé): the accented spelling of a word the list knows is right too.
 */
function knownWithoutAccents(word: string, engine: LanguageEngine["engine"]): boolean {
  const plain = word.normalize("NFD").replace(/\p{M}/gu, "");
  return plain !== word && engine.isKnown(plain);
}

/** Of the words English must know before text counts as English, without the detector. */
const ENGLISH_SHARE = 0.8;
const MIN_WORDS = 3;

/**
 * Whether English knows nearly every word of `text`, and more of them than
 * any other language installed: "Their is a problem." is English even when
 * it's too short for the detector to be sure.
 */
export function looksEnglish(text: string, engines: LanguageEngine[]): boolean {
  const english = engines.find((e) => e.code === "en");
  const words = text.match(/\p{L}+(?:['’]\p{L}+)*/gu)?.filter((w) => w.length > 1) ?? [];
  if (!english || words.length < MIN_WORDS) return false;
  const share = (e: LanguageEngine) => words.filter((w) => e.engine.isKnown(w)).length / words.length;
  const en = share(english);
  return en >= ENGLISH_SHARE && engines.every((e) => e === english || share(e) < en);
}
