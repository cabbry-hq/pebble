import type { Mark } from "./types";

/** A word: letters, with apostrophes inside ("don't", "l'homme"). */
const WORD = /[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*/gu;

/**
 * Text that isn't prose, where a "misspelling" is a name or a code: links,
 * emails, @mentions, #tags, `code`, paths and dotted names (file.txt, api.v2).
 */
const NOT_PROSE = [
  /\bhttps?:\/\/\S+/giu,
  /\bwww\.\S+/giu,
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/gu,
  /[@#][\p{L}\p{N}_]+/gu,
  /`[^`\n]*`/gu,
  /(?:[\p{L}\p{N}_-]+[./\\])+[\p{L}\p{N}_-]+/gu,
];

/** Where in `text` words are never checked. */
function skippedRanges(text: string): [number, number][] {
  const ranges: [number, number][] = [];
  for (const re of NOT_PROSE) for (const m of text.matchAll(re)) ranges.push([m.index, m.index + m[0].length]);
  return ranges;
}

/** True when the word at `start` begins a sentence (or the text, or a line). */
function startsSentence(text: string, start: number): boolean {
  let i = start - 1;
  while (i >= 0 && /[\s"'“‘([]/u.test(text[i])) {
    if (text[i] === "\n" || text[i] === "\r") return true;
    i--;
  }
  return i < 0 || /[.!?…:]/u.test(text[i]);
}

/**
 * Whether a word is worth checking at all. Marks must be right when they
 * show, so anything that may be a name or a code is left alone: capitals
 * inside it (iPhone, PR, McDonald), a capital away from a sentence start
 * (most likely a name), a digit, underscore or hyphen touching it (v2,
 * user_id, e-mail), single letters, and very long runs (a pasted token).
 */
function checkable(text: string, word: string, start: number, end: number): boolean {
  if (word.length < 2 || word.length > 30) return false;
  // Only scripts some word list reads (Latin, and Greek for its pack): 日本語 or Русский can't be judged.
  if (!/^[\p{Script=Latin}\p{Script=Greek}\p{M}'’]+$/u.test(word)) return false;
  if (/\p{Lu}/u.test(word.slice(1))) return false;
  if (/^\p{Lu}/u.test(word) && !startsSentence(text, start)) return false;
  const before = text[start - 1] ?? "";
  const after = text[end] ?? "";
  // Hyphens join compounds the lists rarely hold whole (e-mail, re-onboard).
  return !/[\p{N}_-]/u.test(before) && !/[\p{N}_-]/u.test(after);
}

/**
 * Spelling Marks for `text`: every checkable word `misspelled` says is wrong.
 * Candidates are filled in by the caller (they cost a search per word, and
 * only the Marked words need one).
 */
export function spellingMarks(text: string, misspelled: (word: string) => boolean): Mark[] {
  const skip = skippedRanges(text);
  const marks: Mark[] = [];
  const seen = new Map<string, boolean>();
  for (const m of text.matchAll(WORD)) {
    const start = m.index;
    const end = start + m[0].length;
    if (skip.some(([a, b]) => start < b && end > a)) continue;
    const word = m[0];
    if (!checkable(text, word, start, end)) continue;
    let wrong = seen.get(word);
    if (wrong === undefined) {
      wrong = misspelled(word);
      seen.set(word, wrong);
    }
    if (wrong) marks.push({ start, end, text: word, kind: "spelling", candidates: [] });
  }
  return marks;
}
