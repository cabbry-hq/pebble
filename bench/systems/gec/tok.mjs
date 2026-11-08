// Subword tokenizers for the GEC tagger. Mirrors ml/pebble_ml/gec_tok.py: both read the
// sentence's tokens one at a time, and the tagger reads each token's label at its first
// piece. tokenizer.json is {kind: "wordpiece", vocab} or {kind: "unigram", pieces, specials}.

export const MAX_PIECES = 128;

const isPunct = (ch) => {
  const c = ch.codePointAt(0);
  if ((c >= 33 && c <= 47) || (c >= 58 && c <= 64) || (c >= 91 && c <= 96) || (c >= 123 && c <= 126)) return true;
  return /^\p{P}$/u.test(ch);
};

function wordPiece(vocab) {
  const id = new Map(vocab.map((t, i) => [t, i]));
  const [cls, sep, pad, unk] = ["[CLS]", "[SEP]", "[PAD]", "[UNK]"].map((t) => id.get(t));

  // BERT's basic tokenizer on one token: drop controls, lowercase, strip accents, split
  // punctuation off as its own word.
  function basic(text) {
    const out = [];
    let cur = "";
    for (const ch of text) {
      const c = ch.codePointAt(0);
      if (c === 0 || c === 0xfffd || /^[\p{Cc}\p{Cf}]$/u.test(ch)) continue;
      const n = ch
        .toLowerCase()
        .normalize("NFD")
        .replace(/\p{Mn}/gu, "");
      if (!n) continue;
      if (isPunct(ch)) {
        if (cur) out.push(cur);
        out.push(n);
        cur = "";
      } else cur += n;
    }
    if (cur) out.push(cur);
    return out;
  }

  function pieces(word) {
    const chars = Array.from(word);
    if (chars.length > 100) return [unk];
    const out = [];
    let i = 0;
    while (i < chars.length) {
      let j = chars.length;
      for (; j > i; j--) {
        const p = (i === 0 ? "" : "##") + chars.slice(i, j).join("");
        if (id.has(p)) {
          out.push(id.get(p));
          break;
        }
      }
      if (j === i) return [unk];
      i = j;
    }
    return out;
  }

  const token = (text, tok) => {
    const ids = basic(tok.text).flatMap(pieces);
    return ids.length ? ids : [unk];
  };
  return { kind: "wordpiece", cls, sep, pad, unk, token };
}

function unigram(pieces, specials) {
  const id = new Map();
  pieces.forEach(([p], i) => id.set(p, i)); // last wins, as in the Python dict
  const score = pieces.map(([, s]) => s);
  let maxlen = 0,
    minScore = Infinity;
  for (const [p, s] of pieces) {
    maxlen = Math.max(maxlen, Array.from(p).length);
    minScore = Math.min(minScore, s);
  }
  const unkScore = minScore - 10;
  const { cls, sep, pad, unk } = specials;

  function viterbi(s) {
    const ch = Array.from(s),
      n = ch.length;
    const best = new Float64Array(n + 1).fill(-1e18);
    best[0] = 0;
    const back = Array.from({ length: n + 1 });
    for (let e = 1; e <= n; e++) {
      for (let b = Math.max(0, e - maxlen); b < e; b++) {
        if (best[b] <= -1e17) continue;
        let i = id.get(ch.slice(b, e).join("")),
          v;
        if (i !== undefined) v = best[b] + score[i];
        else if (e - b === 1) {
          v = best[b] + unkScore;
          i = unk;
        } else continue;
        if (v > best[e]) {
          best[e] = v;
          back[e] = [b, i];
        }
      }
    }
    const out = [];
    for (let e = n; e > 0;) {
      const [b, i] = back[e];
      out.push(i);
      e = b;
    }
    out.reverse();
    return out.filter((i, k) => !(i === unk && k && out[k - 1] === i));
  }

  const token = (text, tok, first) => {
    let w = tok.text.normalize("NFKC");
    if (first || (tok.start > 0 && /\s/u.test(text[tok.start - 1]))) w = "▁" + w;
    const ids = viterbi(w);
    return ids.length ? ids : [unk];
  };
  return { kind: "unigram", cls, sep, pad, unk, token };
}

export function loadTokenizer(json) {
  return json.kind === "wordpiece" ? wordPiece(json.vocab) : unigram(json.pieces, json.specials);
}

// ids ([CLS] ... [SEP]) and, per token, the index of its first piece (0 past the limit).
export function encode(tk, text, toks) {
  const ids = [tk.cls],
    first = [];
  for (let k = 0; k < toks.length; k++) {
    const p = tk.token(text, toks[k], k === 0);
    if (ids.length + p.length >= MAX_PIECES) {
      for (; k < toks.length; k++) first.push(0);
      break;
    }
    first.push(ids.length);
    ids.push(...p);
  }
  ids.push(tk.sep);
  return { ids, first };
}
