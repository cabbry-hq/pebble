import type { Mark } from "./types";

const WORDY = /[\p{L}\p{M}\p{N}'’_-]/u;

/**
 * Carry Marks found in `before` over to `after`: Marks before the edit stay,
 * Marks after it move by its length, and Marks it touched are dropped (the
 * next check finds them again if they're still wrong). Mutates in place, so a
 * shown Mark keeps its element.
 */
export function shiftMarks(marks: Mark[], before: string, after: string): Mark[] {
  if (before === after) return marks;
  let head = 0;
  const max = Math.min(before.length, after.length);
  while (head < max && before[head] === after[head]) head++;
  let tail = 0;
  while (tail < max - head && before[before.length - 1 - tail] === after[after.length - 1 - tail]) tail++;
  const editEnd = before.length - tail;
  const delta = after.length - before.length;
  // A space or punctuation typed right after (or before) a Mark leaves its word as it was.
  const inserted = editEnd === head ? after.slice(head, after.length - tail) : "";
  const apart = (ch: string | undefined) => !!ch && !WORDY.test(ch);
  const out: Mark[] = [];
  for (const m of marks) {
    if (m.end < head || (m.end === head && apart(inserted[0]))) out.push(m);
    else if (m.start > editEnd || (m.start === editEnd && apart(inserted.at(-1)))) {
      m.start += delta;
      m.end += delta;
      out.push(m);
    }
  }
  return out;
}
