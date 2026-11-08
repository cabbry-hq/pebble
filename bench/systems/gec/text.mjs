// Tokens, the token diff and char edits. Mirrors ml/pebble_ml/gec_text.py line for line;
// offsets here are UTF-16 indices (the Python side converts its code-point offsets).
//
// A token is a word (ASCII letters/digits with inner apostrophes) or one other non-space
// character. diff(a, b): strip the common prefix and suffix, then a Levenshtein alignment
// of the middle (match 0, case-only change 0.1, other substitution 1, insert/delete 1;
// walking back from the end, ties prefer substitution, then deletion, then insertion).

const TOKEN_RE = /[A-Za-z0-9]+(?:'[A-Za-z0-9]+)*|[^\sA-Za-z0-9]/gu;

export const normalize = (text) => text.replace(/[’‘]/g, "'");

export function tokens(text) {
  const out = [];
  for (const m of text.matchAll(TOKEN_RE)) out.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
  return out;
}

export const isWord = (t) => /^[\p{L}\p{N}]/u.test(t);
export const isSpace = (s) => s.length > 0 && /^\s+$/u.test(s);

const cost = (a, b) => (a === b ? 0 : a.toLowerCase() === b.toLowerCase() ? 0.1 : 1);

export function align(a, b) {
  const n = a.length,
    m = b.length;
  let p = 0;
  while (p < n && p < m && a[p] === b[p]) p++;
  let s = 0;
  while (s < n - p && s < m - p && a[n - 1 - s] === b[m - 1 - s]) s++;
  const A = a.slice(p, n - s),
    B = b.slice(p, m - s);
  const N = A.length,
    M = B.length;
  const D = Array.from({ length: N + 1 }, () => new Float64Array(M + 1));
  for (let i = 1; i <= N; i++) D[i][0] = i;
  for (let j = 1; j <= M; j++) D[0][j] = j;
  for (let i = 1; i <= N; i++)
    for (let j = 1; j <= M; j++)
      D[i][j] = Math.min(D[i - 1][j - 1] + cost(A[i - 1], B[j - 1]), D[i - 1][j] + 1, D[i][j - 1] + 1);
  const mid = [];
  let i = N,
    j = M;
  while (i > 0 || j > 0) {
    if (i > 0 && j > 0 && Math.abs(D[i][j] - (D[i - 1][j - 1] + cost(A[i - 1], B[j - 1]))) < 1e-9) {
      mid.push([A[i - 1] === B[j - 1] ? "=" : "s", p + i - 1, p + j - 1]);
      i--;
      j--;
    } else if (i > 0 && Math.abs(D[i][j] - (D[i - 1][j] + 1)) < 1e-9) {
      mid.push(["d", p + i - 1, -1]);
      i--;
    } else {
      mid.push(["i", -1, p + j - 1]);
      j--;
    }
  }
  mid.reverse();
  const head = Array.from({ length: p }, (_, k) => ["=", k, k]);
  const tail = Array.from({ length: s }, (_, k) => ["=", n - s + k, m - s + k]);
  return [...head, ...mid, ...tail];
}

export function hunks(a, b) {
  const out = [];
  let ai = 0,
    bj = 0,
    cur = null;
  for (const [op, i, j] of align(a, b)) {
    if (op === "=") {
      if (cur) {
        out.push(cur);
        cur = null;
      }
      ai = i + 1;
      bj = j + 1;
      continue;
    }
    if (!cur) cur = { i1: ai, i2: ai, j1: bj, j2: bj, steps: [] };
    cur.steps.push([op, i, j]);
    if (i >= 0) {
      cur.i2 = i + 1;
      ai = i + 1;
    }
    if (j >= 0) {
      cur.j2 = j + 1;
      bj = j + 1;
    }
  }
  if (cur) out.push(cur);
  return out;
}

export function charEdit(src, st, tgt, tt, h) {
  const rep = h.j2 > h.j1 ? tgt.slice(tt[h.j1].start, tt[h.j2 - 1].end) : "";
  if (h.i2 > h.i1) {
    let s = st[h.i1].start,
      e = st[h.i2 - 1].end;
    if (!rep) {
      if (h.i1 > 0 && st[h.i1 - 1].end < s) {
        s = isSpace(src.slice(st[h.i1 - 1].end, s)) ? st[h.i1 - 1].end : s;
      } else if (h.i2 < st.length && e < st[h.i2].start && isSpace(src.slice(e, st[h.i2].start))) {
        e = st[h.i2].start;
      }
    }
    return [s, e, rep];
  }
  if (h.i1 > 0) {
    const p = st[h.i1 - 1].end;
    return [p, p, (isWord(tt[h.j1].text) ? " " : "") + rep];
  }
  const p = st.length ? st[0].start : 0;
  return [p, p, rep + (st.length ? " " : "")];
}

export function applyEdits(text, edits) {
  const sorted = [...edits].sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let out = "",
    pos = 0;
  for (const [s, e, r] of sorted) {
    if (s < pos) continue;
    out += text.slice(pos, s) + r;
    pos = e;
  }
  return out + text.slice(pos);
}

export function textEdits(src, tgt) {
  const st = tokens(src),
    tt = tokens(tgt);
  return hunks(
    st.map((t) => t.text),
    tt.map((t) => t.text),
  ).map((h) => {
    const [start, end, replacement] = charEdit(src, st, tgt, tt, h);
    return {
      start,
      end,
      replacement,
      i1: h.i1,
      i2: h.i2,
      srcToks: st.slice(h.i1, h.i2).map((t) => t.text),
      tgtToks: tt.slice(h.j1, h.j2).map((t) => t.text),
    };
  });
}
