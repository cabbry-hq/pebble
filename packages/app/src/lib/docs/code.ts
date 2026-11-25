/**
 * Docs' code blocks (Insert › Building blocks › Code block). In the text Docs
 * hands an extension, a block starts with U+EC03 and ends with U+EC02, private
 * characters of its own (seen 2026-11-15); it draws the code in its monospace
 * font. Code isn't prose: Marks and Candidates leave it alone.
 */
const START = "";
const END = "";
const BLOCK = /[^]*?/g;

/** `text` with each code block's characters (but its line ends) read as object characters: the same offsets. */
export function blankCode(text: string): string {
  if (!text.includes(START)) return text;
  return text.replace(BLOCK, (block) => block.replace(/[^\n]/g, "￼"));
}

/** Whether offset `at` of `text` is inside a code block. */
export function inCode(text: string, at: number): boolean {
  const start = text.lastIndexOf(START, at - 1);
  return start >= 0 && text.lastIndexOf(END, at - 1) < start;
}
