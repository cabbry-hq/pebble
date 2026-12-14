/**
 * The part of a long Field's text to check: at most `max` units around the
 * caret, without the word cut at either edge, whose head or tail ("aph" of
 * "Paragraph") would otherwise get a Mark. `from` is where `text` starts.
 */
export function checkWindow(full: string, caret: number, max: number): { from: number; text: string } {
  if (full.length <= max) return { from: 0, text: full };
  let from = Math.max(0, Math.min(caret - max / 2, full.length - max));
  let to = from + max;
  // Cut inside a word (letters on both sides of the edge): start after it, end before it.
  if (from > 0 && /\S/.test(full[from - 1]) && /\S/.test(full[from])) {
    const space = full.slice(from, to).search(/\s/);
    if (space >= 0) from += space + 1;
  }
  if (to < full.length && /\S/.test(full[to - 1]) && /\S/.test(full[to])) {
    const space = full.slice(from, to).search(/\s\S*$/);
    if (space >= 0) to = from + space + 1;
  }
  return { from, text: full.slice(from, to) };
}
