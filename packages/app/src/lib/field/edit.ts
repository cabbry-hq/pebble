/** Helpers both kinds of Field write and read text with. */

export const WORD_CHAR = /[\p{L}\p{M}'’]/u;

/** Insert text as if typed: keeps the page's undo stack and its input events. */
export function insertText(text: string): boolean {
  try {
    return document.execCommand("insertText", false, text);
  } catch {
    return false;
  }
}

/**
 * Whether `text` holds nothing to rewrite: only whitespace, and the characters
 * editors leave for what isn't text (U+FFFC for a chip or an image, zero-width
 * spaces). Read from such a box, it's an empty one.
 */
export const blank = (text: string) => !text.replace(/[\uFFFC\u200B-\u200D\u2060\uFEFF]/g, "").trim();

/** Text compared without the whitespace editors add or drop around paragraphs. */
export const squash = (t: string) => t.replace(/\s+/g, " ").trim();

export function wordBefore(text: string, caret: number): { start: number; word: string } | null {
  if (caret < text.length && WORD_CHAR.test(text[caret])) return null; // mid-word
  let start = caret;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start--;
  while (start < caret && /['’]/.test(text[start])) start++;
  if (start === caret) return null;
  return { start, word: text.slice(start, caret) };
}

/** A space to put before `text` so it doesn't run into the character before it. */
export function gapAfter(before: string | undefined, text: string): string {
  return before && !/\s/.test(before) && !/^\s/.test(text) ? " " : "";
}

/**
 * `rewrite` with the spaces and line breaks `text` starts and ends with: a selection that took in a
 * paragraph's break (a triple click, Shift+End in Word) keeps it, though the Rewrite came back without.
 */
export function keepEdges(text: string, rewrite: string): string {
  const lead = /^\s*/.exec(text)?.[0] ?? "";
  const trail = text.trim() ? (/\s*$/.exec(text)?.[0] ?? "") : "";
  return lead + rewrite.trim() + trail;
}

/**
 * Whether Space taking a Mark's fix types its space too. It does where Space was the writer's next
 * keystroke on the word they're writing: the caret just after the Mark (`atEnd`) and at the end of
 * its line (`next`, the text after the caret, is empty or starts a new line). A Mark gone back to
 * mid-text already has its space, or a comma, after it.
 */
export function markTakesSpace(atEnd: boolean, next: string): boolean {
  return atEnd && (next === "" || /^[\n\r\u2028\u2029]/u.test(next));
}
