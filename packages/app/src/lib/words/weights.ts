/**
 * How the Correction score weighs spelling against frequency. A score is
 * roughly a log-probability: the word's frequency prior, minus what its
 * misspelling costs. The values were tuned on the dev half of the spelling
 * benchmark (bench/spell) and checked on the other half.
 *
 * Three were set by judgement over the tuned value, at a cost of at most
 * half a point of first-place accuracy and none in the first four:
 * `farRatio` stays at 0.6 so "nolij" still finds "knowledge" (0.5 drops it),
 * `splitRank` keeps a floor (no floor scored within one item), and `split`
 * is -1, not -2, so "alot" gives "a lot" before "all".
 *
 * Mutable only so the benchmark can search over them; nothing else writes it.
 */
export const WEIGHTS = {
  /** What one edit beyond the first costs, in log-frequency (one edit ≈ 90× rarer). */
  edit: 4.5,
  /** Same primary pronunciation as the typed word. */
  sound: 2.4,
  /** Same first letter: people rarely get the first letter wrong. */
  firstLetter: 1.5,
  /** The prior of a known word outside the ranked list, below its rarest word. */
  rare: -12,
  /** A word outside the ranked list must be at most this far in spelling. */
  rareEdits: 1,
  /** What a far sound-alike ("nolij" → "knowledge") pays on top of its frequency. */
  far: 3.5,
  /** A far sound-alike is offered only within this many edits per letter of the longer word. */
  farRatio: 0.6,
  /** Two words run together, scored from the rarer half, plus this. */
  split: -1,
  /** Both halves of a split must be at least this common (rank in the ranked list). */
  splitRank: 20000,
  /** A half of two letters must be this common ("in", "of", but not "na" or "un"). */
  splitShortRank: 300,
  /**
   * What a Completion gets over a Correction of the same frequency: every
   * letter typed was right, and the rest is still to come. Set on the dev
   * half (2 was best of 0.5 to 3; top-4 never fell) and so that four letters
   * reach the word ("occa" → "occasion", "tomor" → "tomorrow"). A far more
   * common slip still wins: "teh" stays "the".
   */
  completion: 2,
  /** A substitution between neighbouring keys. */
  neighbour: 0.7,
};
