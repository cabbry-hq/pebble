/**
 * When Marks show, the same in the browser and in the desktop app: a word
 * finished shows its Mark in about 0.4 s, and the word just typed in about
 * 0.7 s (Grammarly: 0.7–1 s), from the check that found it.
 */

/** Typing pauses this long before the text is checked. */
export const CHECK_AFTER_MS = 200;
/** A Mark on the word just typed waits this long after the last key before it shows: that word has Candidates of its own meanwhile. */
export const HOLD_MS = 500;
