import type { CaretRect } from "@/lib/field/caret";
import type { WordAtCaret } from "@/lib/field/field";
import type { Mark, MarksResult } from "./types";

/** What the Marks controller needs from the page it runs in: checking, and the Island to show help in. */
export interface MarksHost {
  /** Ask the background for Marks. */
  check(text: string, lang: string | undefined): Promise<MarksResult>;
  /**
   * Show help for a Mark: the pointer rested on it, or the caret went into it.
   * `field` is the Field the Mark is in, which may no longer have focus.
   * `atEnd`: the caret sits just after the Mark, where the writer may be
   * about to go on typing (Enter for a new line) rather than fix it.
   * `space`: Space taking a fix types its space too (`markTakesSpace`).
   */
  open(
    mark: Mark,
    word: WordAtCaret,
    anchor: () => CaretRect | null,
    via: "hover" | "caret",
    field: HTMLElement,
    atEnd: boolean,
    space: boolean,
  ): void;
  /** The pointer or caret left the Mark that was opened. */
  leave(via: "hover" | "caret"): void;
  /** The Field Marks held is gone: removed, locked, hidden or fading out. */
  gone(field: HTMLElement): void;
  /** Whether a pointer event is over Pebble's own UI (the Island). */
  overOwnUi(e: PointerEvent): boolean;
}
