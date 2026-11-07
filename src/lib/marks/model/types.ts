/** A sentence as token ids, each with the span of the source it came from. */
export interface Encoded {
  ids: number[];
  /** [start, end) in the source per token, in UTF-16 units; [0, 0] for the special tokens. */
  offsets: [number, number][];
}

export interface Tokenizer {
  encode(text: string): Encoded;
}

/**
 * The kinds of slip the models flag:
 * - CONF: a mixed-up word (their/there, tu/tú).
 * - SVA: a verb that doesn't match its subject.
 * - ACC: a verb missing its accent, or carrying a wrong one (Spanish: llego/llegó).
 * - GN: the gender or number of a word next to its noun (Spanish: los casas).
 */
export type Family = "CONF" | "SVA" | "ACC" | "GN";

/** One slip in a sentence, offsets into it. */
export interface Flag {
  start: number;
  end: number;
  word: string;
  suggestion: string;
  family: Family;
  p: number;
}

/** A word the model has a say about, and the labels it may pick for it. */
export interface Decision {
  start: number;
  end: number;
  word: string;
  candidates: number[];
  /** The token the decision is read at. */
  token: number;
}

/**
 * What a model's labels mean. A model labels every token, but only words with
 * a choice (a confusable, an agreement verb…) are read, and only among their
 * own candidates; everything else is never touched.
 */
export interface LabelReader {
  /** How many labels per token in the logits. */
  readonly size: number;
  /** Cheap test before running the model at all: does `text` hold any word it can flag? */
  mayFlag(text: string): boolean;
  decisions(text: string, enc: Encoded): Decision[];
  /** Flags from the logits ([tokens × labels], row-major), at the tuned thresholds. */
  flags(decisions: Decision[], logits: Float32Array): Flag[];
}

/** Softmax over one decision's candidates; the best label that isn't KEEP, and its probability. */
export function bestChange(
  d: Decision,
  logits: Float32Array,
  size: number,
  keep: number,
): { label: number; p: number } {
  const z = d.candidates.map((c) => logits[d.token * size + c]);
  const max = Math.max(...z);
  const ex = z.map((v) => Math.exp(v - max));
  const sum = ex.reduce((a, b) => a + b, 0);
  let label = keep;
  let p = 0;
  d.candidates.forEach((c, i) => {
    if (c !== keep && ex[i] / sum > p) {
      p = ex[i] / sum;
      label = c;
    }
  });
  return { label, p };
}

/** "Their" → "There", "THEIR" → "THERE". */
export function matchCase(src: string, target: string): string {
  if (src.length > 1 && src === src.toUpperCase() && src !== src.toLowerCase()) return target.toUpperCase();
  if (src[0] !== src[0].toLowerCase()) return target[0].toUpperCase() + target.slice(1);
  return target;
}
