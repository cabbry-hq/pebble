import type { Encoded, Tokenizer } from "./types";

/**
 * SentencePiece Unigram, the XLM-R tokenizer the Spanish model was trained
 * with (its vocabulary trimmed to Spanish: `vocab.json` is [piece, score] by
 * id). A port of `ml/bench/infer_es.mjs`, which matches the Python tokenizer
 * on 1,000 of 1,000 sentences: any change here has to keep that parity.
 *
 * Each word gets "▁" in front and is cut into the pieces with the best total
 * score (Viterbi); a character no piece covers becomes <unk>.
 */
export class Unigram implements Tokenizer {
  private readonly pieces = new Map<string, { id: number; score: number }>();
  private readonly unkScore: number;
  private readonly longest: number;

  constructor(
    vocab: [string, number][],
    private readonly ids: { unk: number; bos: number; eos: number },
    private readonly maxLen: number,
  ) {
    let minScore = 0;
    let longest = 1;
    vocab.forEach(([p, score], id) => {
      // Special pieces (<s>, <unk>, …) never match text.
      if (id === ids.unk || p.startsWith("<")) return;
      this.pieces.set(p, { id, score });
      minScore = Math.min(minScore, score);
      longest = Math.max(longest, Array.from(p).length);
    });
    this.unkScore = minScore - 10;
    this.longest = longest;
  }

  encode(text: string): Encoded {
    const toks = this.words(text)
      .flatMap((w) => this.viterbi(w))
      .slice(0, this.maxLen - 2);
    return {
      ids: [this.ids.bos, ...toks.map((t) => t.id), this.ids.eos],
      offsets: [[0, 0], ...toks.map((t): [number, number] => [t.start, t.end]), [0, 0]],
    };
  }

  /** Words split on whitespace, NFKC per character, each char with its source span. */
  private words(text: string): { chars: string[]; spans: [number, number][] }[] {
    const out: { chars: string[]; spans: [number, number][] }[] = [];
    let cur: { chars: string[]; spans: [number, number][] } | null = null;
    for (let i = 0; i < text.length;) {
      const cp = text.codePointAt(i)!;
      const ch = String.fromCodePoint(cp);
      const w = ch.length;
      if (/\s/u.test(ch) || cp === 0) {
        if (cur) out.push(cur);
        cur = null;
        i += w;
        continue;
      }
      cur ??= { chars: ["▁"], spans: [[i, i]] };
      for (const c of Array.from(ch.normalize("NFKC"))) {
        if (/\s/u.test(c)) continue;
        cur.chars.push(c);
        cur.spans.push([i, i + w]);
      }
      i += w;
    }
    if (cur) out.push(cur);
    return out;
  }

  private viterbi({ chars, spans }: { chars: string[]; spans: [number, number][] }) {
    const n = chars.length;
    const best = new Float64Array(n + 1).fill(-Infinity);
    const back: { from: number; id: number }[] = [];
    best[0] = 0;
    for (let i = 0; i < n; i++) {
      if (best[i] === -Infinity) continue;
      let single = false;
      let sub = "";
      for (let len = 1; len <= this.longest && i + len <= n; len++) {
        sub += chars[i + len - 1];
        const p = this.pieces.get(sub);
        if (!p) continue;
        if (len === 1) single = true;
        const s = best[i] + p.score;
        if (s > best[i + len]) {
          best[i + len] = s;
          back[i + len] = { from: i, id: p.id };
        }
      }
      if (!single && best[i] + this.unkScore > best[i + 1]) {
        best[i + 1] = best[i] + this.unkScore;
        back[i + 1] = { from: i, id: this.ids.unk };
      }
    }
    const toks: { id: number; start: number; end: number }[] = [];
    for (let j = n; j > 0; j = back[j].from) {
      const { from, id } = back[j];
      // A piece covers the source of its real characters, not the "▁".
      const real: [number, number][] = [];
      for (let k = from; k < j; k++) if (!(k === 0 && chars[k] === "▁")) real.push(spans[k]);
      const start = real.length ? real[0][0] : spans[from][0];
      toks.push({ id, start, end: real.length ? real[real.length - 1][1] : start });
    }
    return toks.reverse();
  }
}
