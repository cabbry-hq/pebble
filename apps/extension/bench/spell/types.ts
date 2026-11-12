/** One word to look up, with what the writer meant. */
export interface Item {
  id: string;
  /** A non-word mended into a word, two words run together, or a correct word (false offers). */
  kind: "nonword" | "split" | "correct";
  word: string;
  /** Any of these, lower-case, counts as right. Empty for a correct word. */
  gold: string[];
  split?: "dev" | "test";
}
