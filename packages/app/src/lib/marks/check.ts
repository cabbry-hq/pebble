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
  const choice = chooseLanguage(await deps.detect(text), hint, available);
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
