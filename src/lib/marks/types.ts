import type { Candidate } from "@/lib/words/engine";

/** What a Mark says is wrong: a misspelled word, or a grammar slip. */
export type MarkKind = "spelling" | "grammar";

/**
 * One underlined span in a Field's text. Offsets are UTF-16 code units into
 * the text the check was given (the same units as `String.slice`).
 */
export interface Mark {
  start: number;
  end: number;
  /** The text the span held when it was checked, to tell when it changed. */
  text: string;
  kind: MarkKind;
  /** What could replace the span, best first. Empty: nothing to offer. */
  candidates: Candidate[];
  /** Grammar: a one-line reason, shown above the fixes. */
  message?: string;
}

/** The language a text was checked as (null: none we cover, so no Marks), and its Marks. */
export interface MarksResult {
  lang: string | null;
  marks: Mark[];
}
