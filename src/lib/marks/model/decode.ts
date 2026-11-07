import type { Encoded } from "./tokenizer";

/** `labels.json`, written by the training pipeline's export step. */
export interface ModelLabels {
  labels: string[];
  /** Words that get swapped for one another: ["their", "there", "they're"]. */
  confusion_sets: string[][];
  /** Verbs whose number flips: "is" → "are". Function words first, then the lexicon. */
  agreement_pairs: Record<string, string>;
  verb_lexicon: Record<string, string>;
  /** Lowest probability that raises a flag, per family, tuned on the dev set. */
  thresholds: Record<Family, number>;
  word_regex: string;
  max_len: number;
  do_lower_case: boolean;
}

/** CONF: a mixed-up word (their/there). SVA: a verb that doesn't match its subject. */
export type Family = "CONF" | "SVA";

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
  /** The token the decision is read at: the word's first piece. */
  token: number;
}

/**
 * The model labels every token, but only words in a confusion set or an
 * agreement verb are read, and only among their own candidates (KEEP, AGR,
 * or the other members of the set). Everything else is never touched.
 */
export class LabelSpace {
  private readonly keep: number;
  private readonly agr: number;
  private readonly sets = new Map<string, string[]>();
  private readonly flips: Record<string, string>;
  private readonly wordRe: RegExp;

  constructor(private readonly l: ModelLabels) {
    this.keep = l.labels.indexOf("KEEP");
    this.agr = l.labels.indexOf("AGR");
    for (const set of l.confusion_sets) for (const w of set) this.sets.set(w, set);
    this.flips = { ...l.verb_lexicon, ...l.agreement_pairs };
    this.wordRe = new RegExp(l.word_regex, "g");
  }

  get size(): number {
    return this.l.labels.length;
  }

  /** Cheap test before running the model at all: does `text` hold any word it can flag? */
  mayFlag(text: string): boolean {
    for (const m of text.matchAll(this.wordRe)) if (this.candidatesOf(m[0]).length > 1) return true;
    return false;
  }

  decisions(text: string, enc: Encoded): Decision[] {
    const firstToken = new Map<number, number>();
    enc.offsets.forEach(([s, e], i) => {
      if (e > s && !firstToken.has(s)) firstToken.set(s, i);
    });
    const out: Decision[] = [];
    for (const m of text.matchAll(this.wordRe)) {
      const candidates = this.candidatesOf(m[0]);
      const token = firstToken.get(m.index);
      if (candidates.length > 1 && token !== undefined)
        out.push({ start: m.index, end: m.index + m[0].length, word: m[0], candidates, token });
    }
    return out;
  }

  /** Flags from the logits ([tokens × labels], row-major), at the tuned thresholds. */
  flags(decisions: Decision[], logits: Float32Array): Flag[] {
    const n = this.size;
    const out: Flag[] = [];
    for (const d of decisions) {
      const z = d.candidates.map((c) => logits[d.token * n + c]);
      const max = Math.max(...z);
      const ex = z.map((v) => Math.exp(v - max));
      const sum = ex.reduce((a, b) => a + b, 0);
      let best = this.keep;
      let p = 0;
      d.candidates.forEach((c, i) => {
        if (c !== this.keep && ex[i] / sum > p) {
          p = ex[i] / sum;
          best = c;
        }
      });
      if (best === this.keep) continue;
      const family: Family = best === this.agr ? "SVA" : "CONF";
      if (p < this.l.thresholds[family]) continue;
      const target = best === this.agr ? this.flips[d.word.toLowerCase()] : this.l.labels[best];
      out.push({ start: d.start, end: d.end, word: d.word, suggestion: matchCase(d.word, target), family, p });
    }
    return out;
  }

  private candidatesOf(word: string): number[] {
    const w = word.toLowerCase();
    const ids = [this.keep];
    if (this.flips[w]) ids.push(this.agr);
    for (const c of this.sets.get(w) ?? []) if (c !== w) ids.push(this.l.labels.indexOf(c));
    return ids;
  }
}

/** "Their" → "There", "THEIR" → "THERE". */
export function matchCase(src: string, target: string): string {
  if (src.length > 1 && src === src.toUpperCase()) return target.toUpperCase();
  if (src[0] !== src[0].toLowerCase()) return target[0].toUpperCase() + target.slice(1);
  return target;
}
