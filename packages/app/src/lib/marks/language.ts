import type { LanguageEngine } from "@/lib/words/across";
import { packForLang } from "@/lib/words/languages";

/** What the language detector said about a text. */
export interface Detection {
  isReliable: boolean;
  languages: { language: string; percentage: number }[];
}

/**
 * How a text is checked:
 * - `{ code }`: as that language (one of `available`).
 * - `{ code: null, all: true }`: no clear answer, so a word is Marked only
 *   when every available language says it's misspelled.
 * - `{ code: null, all: false }`: a language we don't cover; no Marks at all,
 *   rather than every word Marked as a misspelling.
 */
export interface LanguageChoice {
  code: string | null;
  all: boolean;
}

/** Below this share of the text, a detected language is a guess. */
const MIN_SHARE = 60;

/**
 * Which language to check `text` as. The detector leads when it's sure; then
 * the Field's `lang` attribute; then every language at once. `available` is
 * what the writer can check in: English, plus the Pro packs installed.
 */
export function chooseLanguage(detected: Detection, hint: string | undefined, available: string[]): LanguageChoice {
  const top = detected.languages[0];
  if (detected.isReliable && top && top.percentage >= MIN_SHARE) {
    const code = codeFor(top.language, available);
    return code ? { code, all: false } : { code: null, all: false };
  }
  const fromHint = codeFor(hint, available);
  if (fromHint) return { code: fromHint, all: false };
  return { code: null, all: true };
}

/** A detector or `lang` code ("en-US", "pt-BR", "nb") as one of `available`. */
function codeFor(lang: string | undefined, available: string[]): string | undefined {
  if (!lang || lang === "und") return undefined;
  if (lang.toLowerCase().split(/[-_]/)[0] === "en") return available.includes("en") ? "en" : undefined;
  return packForLang(lang, available);
}

/** A word for `wordsDetection`: letters, with apostrophes inside. */
const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;
/** Fewer words than this say nothing about a language. */
const MIN_WORDS = 2;
/** The words looked at: a long box's first ones say enough. */
const MAX_WORDS = 400;
/** Two languages closer than this (in points of share) are both possible. */
const MIN_LEAD = 15;

/**
 * Which language `text` is in, by the share of its words each word list
 * knows: a detector where the platform has none (the desktop app). It's sure
 * when the top language knows most of the words and clearly more than the
 * next one; English text in English alone is sure when most words are real.
 */
export function wordsDetection(text: string, engines: LanguageEngine[]): Detection {
  const words = (text.match(WORD) ?? []).filter((w) => w.length > 1).slice(0, MAX_WORDS);
  if (words.length < MIN_WORDS || !engines.length) return { isReliable: false, languages: [] };
  const languages = engines
    .map(({ code, engine }) => ({
      language: code,
      percentage: Math.round((100 * words.filter((w) => engine.isKnown(w)).length) / words.length),
    }))
    .sort((a, b) => b.percentage - a.percentage);
  const [top, next] = languages;
  const isReliable = top.percentage >= MIN_SHARE && (!next || top.percentage - next.percentage >= MIN_LEAD);
  return { isReliable, languages };
}
