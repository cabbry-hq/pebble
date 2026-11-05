import type { WordAtCaret } from "@/lib/field/field";
import type { Candidate } from "@/lib/words/engine";

/** Every shape the Island can take. `hidden` is the only one with nothing on screen. */
export type IslandState =
  | { kind: "hidden" }
  | {
      kind: "candidates";
      word: WordAtCaret;
      candidates: Candidate[];
      /** -1 until Pick Mode starts. */
      highlight: number;
      picking: boolean;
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
  | { kind: "rewrites"; rewrites: string[]; original: string; highlight: number }
  | { kind: "connect"; reason: string }
  | { kind: "message"; text: string; tone: "error" | "info" };

export type IslandKind = IslandState["kind"];
