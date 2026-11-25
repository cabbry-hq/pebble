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
