import type { WordAtCaret } from "@/lib/field/field";
import type { Mark } from "@/lib/marks/types";
import type { Candidate } from "@/lib/words/engine";

/** Every shape the Island can take. `hidden` is the only one with nothing on screen. */
export type IslandState =
  | { kind: "hidden" }
  | {
      kind: "candidates";
      word: WordAtCaret;
      candidates: Candidate[];
      /** -1 until Pick Mode starts (0 from the start with "Select the first suggestion"). */
      highlight: number;
      picking: boolean;
      /** Which way Tab or the arrows last moved the highlight, so going past an end can loop round. */
      step?: 1 | -1;
      /** Opened for a Mark in the text (the pointer rested on it, or the caret went in), not for the word being typed. */
      mark?: Mark;
      via?: "hover" | "caret";
      /** For a Mark: Space taking a fix types its space too (`markTakesSpace`). */
      space?: boolean;
    }
  | { kind: "learn"; word: string; learned: boolean }
  | { kind: "charging"; ms: number }
  | {
      kind: "composer";
      refining: string[] | null;
      draft: string;
      /** The Field is empty: the Instruction asks for new text, not a rewrite. */
      writing: boolean;
    }
  | { kind: "generating"; rewrites: string[]; original: string }
  | {
      kind: "rewrites";
      rewrites: string[];
      original: string;
      highlight: number;
      /** The Rewrite last applied while the list stayed open (in the text, or copied). */
      applied?: number;
    }
  | { kind: "connect"; reason: string }
  | { kind: "message"; text: string; tone: "error" | "info" };

export type IslandKind = IslandState["kind"];
