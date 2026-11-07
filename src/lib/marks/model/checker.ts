import type { Mark } from "../types";
import type { Flag, LabelReader, Tokenizer } from "./types";

/** Runs the model on one sentence's token ids; returns logits [ids.length × labels]. */
export type RunModel = (ids: number[]) => Promise<Float32Array>;

/** Sentences remembered with their flags: typing changes one sentence, the rest come from here. */
const CACHE_SIZE = 400;

const LABELS: Record<Flag["family"], string> = {
  CONF: "Wrong word",
  SVA: "Verb form",
  ACC: "Accent",
  GN: "Gender or number",
};

/**
 * The grammar model's Marks for a whole text. The model was trained on single
 * sentences, so the text is cut into sentences and each is checked alone;
 * a sentence with no word the model has a say about is never run at all.
 * Runs are one at a time (an ONNX session takes one run at once).
 */
export class ModelChecker {
  private readonly cache = new Map<string, Flag[]>();
  private readonly segmenter: Intl.Segmenter;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly tok: Tokenizer,
    private readonly space: LabelReader,
    private readonly run: RunModel,
    /** The language sentences are cut by: "en", "es". */
    locale: string,
  ) {
    this.segmenter = new Intl.Segmenter(locale, { granularity: "sentence" });
  }

  async marks(text: string): Promise<Mark[]> {
    const out: Mark[] = [];
    for (const { segment, index } of this.segmenter.segment(text)) {
      // Without the space after it: a sentence that gained a next one is still the same sentence.
      const sentence = segment.trimEnd();
      if (!this.space.mayFlag(sentence)) continue;
      for (const f of await this.sentence(sentence)) out.push(toMark(f, index, sentence));
    }
    return out;
  }

  /** Flags for one sentence, offsets into it. */
  private async sentence(raw: string): Promise<Flag[]> {
    const hit = this.cache.get(raw);
    if (hit) {
      // Most recently used last, so the oldest is dropped first.
      this.cache.delete(raw);
      this.cache.set(raw, hit);
      return hit;
    }
    // Curly apostrophes as straight ones: the same length, so offsets hold.
    const text = raw.replace(/[‘’]/g, "'");
    const enc = this.tok.encode(text);
    const decisions = this.space.decisions(text, enc);
    let flags: Flag[] = [];
    if (decisions.length) {
      const logits = await this.serial(() => this.run(enc.ids));
      flags = this.space.flags(decisions, logits);
    }
    this.cache.set(raw, flags);
    if (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
    return flags;
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }
}

function toMark(f: Flag, offset: number, sentence: string): Mark {
  // The writer types curly apostrophes: the fix does too.
  const word = sentence.includes("’") ? f.suggestion.replace(/'/g, "’") : f.suggestion;
  const text = sentence.slice(f.start, f.end);
  return {
    start: offset + f.start,
    end: offset + f.end,
    text,
    kind: "grammar",
    candidates: [{ word, kind: "grammar" }],
    message: message(f.family, text, word),
    label: LABELS[f.family],
  };
}

function message(family: Flag["family"], text: string, word: string): string {
  switch (family) {
    case "SVA":
      return `“${text}” doesn't match its subject: “${word}”.`;
    case "GN":
      return `“${text}” doesn't match its noun: “${word}”.`;
    case "ACC":
      return `The accent goes like this here: “${word}”.`;
    case "CONF":
      return `“${word}” fits here, not “${text}”.`;
  }
}

/**
 * Harper's and the model's Marks together. Where both speak about the same
 * words, Harper's wins: its rules are exact and its message explains more.
 */
export function mergeGrammar(harper: Mark[], model: Mark[]): Mark[] {
  const extra = model.filter((m) => !harper.some((h) => m.start < h.end && m.end > h.start));
  return [...harper, ...extra].sort((a, b) => a.start - b.start || a.end - b.end);
}
