import { HOLD_MS } from "@/lib/marks/timing";
import type { Mark } from "@/lib/marks/types";

/**
 * Splits a check's Marks into those that show now and those on the word the
 * caret is in while the writer is still typing it: that word has Candidates of
 * its own, so its Mark waits until the writer stops, and then shows as it was
 * found, without reading the box again.
 */
export function holdTyping(marks: Mark[], caret: number, sinceTyped: number) {
  const typing = (m: Mark) => sinceTyped < HOLD_MS && m.start <= caret && caret <= m.end;
  return { now: marks.filter((m) => !typing(m)), held: marks.filter(typing), wait: HOLD_MS - sinceTyped };
}
