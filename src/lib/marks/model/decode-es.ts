import { bestChange, matchCase, type Decision, type Encoded, type Family, type Flag, type LabelReader } from "./types";

type Slot = "ms" | "fs" | "mp" | "fp";
const SLOTS: Slot[] = ["ms", "fs", "mp", "fp"];
const UNIT_RE = /[0-9A-Za-zÀ-ÖØ-öø-ÿ]+/g;

/** The Spanish model's `labels.json`, written by the training pipeline's export step. */
export interface SpanishLabels {
  labels: string[];
  /** ["tu", "tú"], ["porque", "por qué", "porqué", "por que"]… */
  confusion_sets: string[][];
  lexicon: {
    /** A third-person verb and its other number: "había" → "habían". */
    sva: Record<string, string>;
    /** A verb form and its accent fixed: "llego" → "llegó". */
    acc: Record<string, string>;
    /** A determiner or adjective and its four forms: "los" → {ms: "el", fs: "la", mp: "los", fp: "las"}. */
    gn: Record<string, Partial<Record<Slot, string>>>;
  };
  thresholds: Record<Family, number>;
  max_len: number;
  unk_id: number;
  special_ids: Record<string, number>;
}

/**
 * Spanish: a word may be a confusable (picks among its set), an agreement
 * verb (AGR), a verb whose accent may be off (ACC), or a word with gender and
 * number (one label per form, GN_MS…GN_FP). "por qué", "por que" and "a ver"
 * are read as one unit. Read at the token covering the unit's first character.
 */
export class SpanishReader implements LabelReader {
  private readonly keep: number;
  private readonly agr: number;
  private readonly acc: number;
  private readonly gn: Record<Slot, number>;
  private readonly gnIds: Set<number>;
  private readonly sets = new Map<string, string[]>();
  private readonly multi: Set<string>;

  constructor(private readonly l: SpanishLabels) {
    const id = (s: string) => l.labels.indexOf(s);
    this.keep = id("KEEP");
    this.agr = id("AGR");
    this.acc = id("ACC");
    this.gn = { ms: id("GN_MS"), fs: id("GN_FS"), mp: id("GN_MP"), fp: id("GN_FP") };
    this.gnIds = new Set(Object.values(this.gn));
    for (const set of l.confusion_sets) for (const w of set) this.sets.set(w, set);
    this.multi = new Set(l.confusion_sets.flat().filter((w) => w.includes(" ")));
  }

  get size(): number {
    return this.l.labels.length;
  }

  mayFlag(text: string): boolean {
    return this.units(text).some(([, , w]) => this.candidatesOf(w).length > 1);
  }

  decisions(text: string, enc: Encoded): Decision[] {
    const covering = new Map<number, number>();
    enc.offsets.forEach(([s, e], i) => {
      for (let c = s; c < e; c++) if (!covering.has(c)) covering.set(c, i);
    });
    const out: Decision[] = [];
    for (const [start, end, word] of this.units(text)) {
      const candidates = this.candidatesOf(word);
      const token = covering.get(start);
      if (candidates.length > 1 && token !== undefined) out.push({ start, end, word, candidates, token });
    }
    return out;
  }

  flags(decisions: Decision[], logits: Float32Array): Flag[] {
    const out: Flag[] = [];
    for (const d of decisions) {
      const { label, p } = bestChange(d, logits, this.size, this.keep);
      if (label === this.keep) continue;
      const family = this.familyOf(label);
      if (p < this.l.thresholds[family]) continue;
      out.push({ start: d.start, end: d.end, word: d.word, suggestion: this.suggestion(d.word, label), family, p });
    }
    return out;
  }

  private familyOf(label: number): Family {
    if (label === this.agr) return "SVA";
    if (label === this.acc) return "ACC";
    return this.gnIds.has(label) ? "GN" : "CONF";
  }

  private suggestion(unit: string, label: number): string {
    const w = unit.toLowerCase();
    const { sva, acc, gn } = this.l.lexicon;
    let s: string;
    if (label === this.agr) s = sva[w];
    else if (label === this.acc) s = acc[w];
    else if (this.gnIds.has(label)) s = gn[w][SLOTS.find((k) => this.gn[k] === label)!]!;
    else s = this.l.labels[label];
    return matchCase(unit, s);
  }

  /** The other forms of a gendered word, each by the label of its first slot. */
  private gnTargets(w: string): number[] {
    const forms = new Map<string, number>();
    const p = this.l.lexicon.gn[w] ?? {};
    for (const s of SLOTS) if (p[s] && p[s] !== w && !forms.has(p[s])) forms.set(p[s], this.gn[s]);
    return [...forms.values()].sort((a, b) => a - b);
  }

  private candidatesOf(unit: string): number[] {
    const w = unit.toLowerCase();
    const ids = [this.keep];
    if (this.l.lexicon.sva[w]) ids.push(this.agr);
    if (this.l.lexicon.acc[w]) ids.push(this.acc);
    ids.push(...this.gnTargets(w));
    for (const c of this.sets.get(w) ?? []) if (c !== w) ids.push(this.l.labels.indexOf(c));
    return ids;
  }

  /** Words, with two-word confusables joined when one space separates them. */
  private units(text: string): [number, number, string][] {
    const ws = [...text.matchAll(UNIT_RE)].map((m): [number, number, string] => [m.index, m.index + m[0].length, m[0]]);
    const out: [number, number, string][] = [];
    for (let i = 0; i < ws.length; i++) {
      const a = ws[i];
      const b = ws[i + 1];
      if (b && b[0] === a[1] + 1 && text[a[1]] === " " && this.multi.has(`${a[2]} ${b[2]}`.toLowerCase())) {
        out.push([a[0], b[1], text.slice(a[0], b[1])]);
        i++;
      } else out.push(a);
    }
    return out;
  }
}
