import { bestChange, matchCase, type Decision, type Encoded, type Flag, type LabelReader } from "./types";

/** The English model's `labels.json`, written by the training pipeline's export step. */
export interface EnglishLabels {
  labels: string[];
  /** Words that get swapped for one another: ["their", "there", "they're"]. */
  confusion_sets: string[][];
  /** Verbs whose number flips: "is" → "are". Function words first, then the lexicon. */
  agreement_pairs: Record<string, string>;
  verb_lexicon: Record<string, string>;
  /** Lowest probability that raises a flag, per family, tuned on the dev set. */
  thresholds: Record<"CONF" | "SVA", number>;
  word_regex: string;
  max_len: number;
  do_lower_case: boolean;
}

/**
 * English: a word in a confusion set picks among KEEP and the set's other
 * members; an agreement verb among KEEP and AGR (its number flipped). Read at
 * the word's first piece.
 */
export class EnglishReader implements LabelReader {
  private readonly keep: number;
  private readonly agr: number;
  private readonly sets = new Map<string, string[]>();
  private readonly flips: Record<string, string>;
  private readonly wordRe: RegExp;

  constructor(private readonly l: EnglishLabels) {
    this.keep = l.labels.indexOf("KEEP");
    this.agr = l.labels.indexOf("AGR");
    for (const set of l.confusion_sets) for (const w of set) this.sets.set(w, set);
    this.flips = { ...l.verb_lexicon, ...l.agreement_pairs };
    this.wordRe = new RegExp(l.word_regex, "g");
  }

  get size(): number {
    return this.l.labels.length;
  }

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

  flags(decisions: Decision[], logits: Float32Array): Flag[] {
    const out: Flag[] = [];
    for (const d of decisions) {
      const { label, p } = bestChange(d, logits, this.size, this.keep);
      if (label === this.keep) continue;
      const family = label === this.agr ? "SVA" : "CONF";
      if (p < this.l.thresholds[family]) continue;
      const target = label === this.agr ? this.flips[d.word.toLowerCase()] : this.l.labels[label];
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
