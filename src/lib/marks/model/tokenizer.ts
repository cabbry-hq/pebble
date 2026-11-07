/**
 * BERT-style uncased WordPiece, the tokenizer the grammar model was trained
 * with (ELECTRA-small's `vocab.txt`). A port of the reference in the training
 * pipeline (`ml/bench/infer.mjs`), which matches the Python tokenizer: any
 * change here has to keep that parity.
 *
 * Each token keeps the span of the source text it came from, in UTF-16 units.
 */

export interface Encoded {
  ids: number[];
  /** [start, end) in the source per token; [0, 0] for [CLS] and [SEP]. */
  offsets: [number, number][];
}

const isSpace = (ch: string) => /\s/u.test(ch);
const isControl = (ch: string) => /[\p{Cc}\p{Cf}]/u.test(ch) && !isSpace(ch);
function isPunct(ch: string): boolean {
  const c = ch.codePointAt(0)!;
  if ((c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126)) return true;
  return /\p{P}/u.test(ch);
}
function isCJK(ch: string): boolean {
  const c = ch.codePointAt(0)!;
  return (
    (c >= 0x4e00 && c <= 0x9fff) ||
    (c >= 0x3400 && c <= 0x4dbf) ||
    (c >= 0x20000 && c <= 0x2a6df) ||
    (c >= 0xf900 && c <= 0xfaff) ||
    (c >= 0x2f800 && c <= 0x2fa1f)
  );
}

interface Piece {
  text: string;
  start: number;
  end: number;
}

export class WordPiece {
  private readonly vocab = new Map<string, number>();
  private readonly unk: number;
  private readonly cls: number;
  private readonly sep: number;

  constructor(
    vocabText: string,
    private readonly maxLen: number,
    private readonly lowerCase = true,
  ) {
    vocabText.split("\n").forEach((t, i) => t && this.vocab.set(t, i));
    const id = (t: string) => {
      const v = this.vocab.get(t);
      if (v === undefined) throw new Error(`vocab has no ${t}`);
      return v;
    };
    this.unk = id("[UNK]");
    this.cls = id("[CLS]");
    this.sep = id("[SEP]");
  }

  encode(text: string): Encoded {
    const toks = this.basic(text)
      .flatMap((w) => this.pieces(w))
      .slice(0, this.maxLen - 2);
    return {
      ids: [this.cls, ...toks.map((t) => t.id), this.sep],
      offsets: [[0, 0], ...toks.map((t): [number, number] => [t.start, t.end]), [0, 0]],
    };
  }

  /** Split on spaces and punctuation, lower-cased and accents stripped, each piece with its source span. */
  private basic(text: string): Piece[] {
    const words: Piece[] = [];
    let cur: Piece | null = null;
    const flush = () => {
      if (cur) words.push(cur);
      cur = null;
    };
    for (let i = 0; i < text.length;) {
      const cp = text.codePointAt(i)!;
      const ch = String.fromCodePoint(cp);
      const w = ch.length;
      if (cp === 0 || cp === 0xfffd || isControl(ch) || isSpace(ch)) {
        if (isSpace(ch)) flush();
        i += w;
        continue;
      }
      const norm = this.lowerCase
        ? ch
            .toLowerCase()
            .normalize("NFD")
            .replace(/\p{Mn}/gu, "")
        : ch;
      if (norm && (isPunct(ch) || isCJK(ch))) {
        flush();
        words.push({ text: norm, start: i, end: i + w });
      } else if (norm) {
        cur ??= { text: "", start: i, end: i };
        cur.text += norm;
        cur.end = i + w;
      }
      i += w;
    }
    flush();
    return words;
  }

  /** Greedy longest-match WordPiece; a word with no split is one [UNK]. */
  private pieces(word: Piece): { id: number; start: number; end: number }[] {
    const chars = Array.from(word.text);
    if (chars.length > 100) return [{ id: this.unk, start: word.start, end: word.end }];
    const out: { id: number; s: number; e: number }[] = [];
    let s = 0;
    while (s < chars.length) {
      let e = chars.length;
      let found: number | undefined;
      while (s < e) {
        found = this.vocab.get((s > 0 ? "##" : "") + chars.slice(s, e).join(""));
        if (found !== undefined) break;
        e--;
      }
      if (found === undefined) return [{ id: this.unk, start: word.start, end: word.end }];
      out.push({ id: found, s, e });
      s = e;
    }
    // Exact sub-spans only when normalising kept one char per source char (ASCII).
    const exact = chars.length === word.end - word.start;
    return out.map((p) => ({
      id: p.id,
      start: exact ? word.start + p.s : word.start,
      end: exact ? word.start + p.e : word.end,
    }));
  }
}
