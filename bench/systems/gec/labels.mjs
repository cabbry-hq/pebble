// Labels -> char edits. Mirrors decode() and match_case() in ml/pebble_ml/gec_labels.py
// and the Infl class in gec_infl.py.
//
// Labels: $KEEP, $DELETE, R:<words> (replace), A:<words> (append after), $VERB_<tag> and
// $NOUN_SG/PL (inflect through infl.json), $CASE_CAP/LOWER, $MERGE_SPACE/HYPHEN (join
// with the next token), $SPLIT_HYPHEN, $SPLIT_<k> (a space after char k). Label 0 sits
// on [CLS] and may only append before the first token.

import { isSpace } from "./text.mjs";

export const KEEP = "$KEEP";
export const DELETE = "$DELETE";
const VERB_TAGS = ["VB", "VBZ", "VBD", "VBN", "VBG"];
const NOUN_TAGS = ["NN", "NNS"];
const I_FORMS = new Set(["I", "I'm", "I've", "I'd", "I'll"]);

// Python's str.isupper / isalpha / per-char isupper
const isUpperChar = (c) => /^\p{Lu}$/u.test(c);
const pyIsUpper = (s) => /\p{L}/u.test(s) && !/[\p{Ll}\p{Lt}]/u.test(s) && /\p{Lu}/u.test(s);
const pyIsAlpha = (s) => s.length > 0 && /^\p{L}+$/u.test(s);
const anyUpperAfterFirst = (w) => Array.from(w).slice(1).some(isUpperChar);
const cap = (w) => w.slice(0, 1).toUpperCase() + w.slice(1);

export class Infl {
  constructor(d) {
    this.verbOf = new Map();
    this.nounOf = new Map();
    for (const v of d.verbs) {
      const forms = v.split("|");
      for (const f of forms) if (!this.verbOf.has(f)) this.verbOf.set(f, forms);
    }
    for (const n of d.nouns) {
      const forms = n.split("|");
      for (const f of forms) if (!this.nounOf.has(f)) this.nounOf.set(f, forms);
    }
    this.adj = new Set(d.adj || []);
  }
  verb(word, tag) {
    const f = this.verbOf.get(word.toLowerCase());
    return f ? f[VERB_TAGS.indexOf(tag)] : null;
  }
  noun(word, tag) {
    const f = this.nounOf.get(word.toLowerCase());
    return f ? f[NOUN_TAGS.indexOf(tag)] : null;
  }
  sameVerb(a, b) {
    const f = this.verbOf.get(a.toLowerCase());
    return f !== undefined && f === this.verbOf.get(b.toLowerCase());
  }
  sameNoun(a, b) {
    const f = this.nounOf.get(a.toLowerCase());
    return f !== undefined && f === this.nounOf.get(b.toLowerCase());
  }
}

export function matchCase(src, w, first) {
  if (I_FORMS.has(w) || anyUpperAfterFirst(w)) return w;
  if (Array.from(src).length > 1 && pyIsUpper(src) && pyIsAlpha(src)) return w.toUpperCase();
  if (pyIsUpper(src.slice(0, 1)) && (!I_FORMS.has(src) || first)) return cap(w);
  return w;
}

// Char edits [start, end, replacement] that labels ask for; impossible labels give none.
export function decode(text, toks, lab, infl) {
  const ed = [];
  if (toks.length && lab[0] && lab[0].startsWith("A:")) {
    let w = lab[0].slice(2);
    if (pyIsUpper(toks[0].text.slice(0, 1))) w = cap(w);
    ed.push([toks[0].start, toks[0].start, w + " "]);
  }
  toks.forEach((t, k) => {
    const L = lab[k + 1];
    if (!L || L === KEEP) return;
    const nxt = k + 1 < toks.length ? toks[k + 1] : null;
    if (L === DELETE) {
      let s = t.start,
        e = t.end;
      if (k > 0 && toks[k - 1].end < s && isSpace(text.slice(toks[k - 1].end, s))) s = toks[k - 1].end;
      else if (nxt && e < nxt.start && isSpace(text.slice(e, nxt.start))) e = nxt.start;
      ed.push([s, e, ""]);
    } else if (L.startsWith("R:")) {
      ed.push([t.start, t.end, matchCase(t.text, L.slice(2), k === 0)]);
    } else if (L.startsWith("A:")) {
      ed.push([t.end, t.end, " " + L.slice(2)]);
    } else if (L.startsWith("$VERB_") || L.startsWith("$NOUN_")) {
      const w = L[1] === "V" ? infl.verb(t.text, L.slice(6)) : infl.noun(t.text, L === "$NOUN_SG" ? "NN" : "NNS");
      if (w && w !== t.text.toLowerCase()) ed.push([t.start, t.end, matchCase(t.text, w, k === 0)]);
    } else if (L === "$CASE_CAP") {
      ed.push([t.start, t.end, cap(t.text)]);
    } else if (L === "$CASE_LOWER") {
      ed.push([t.start, t.end, t.text.toLowerCase()]);
    } else if (
      (L === "$MERGE_SPACE" || L === "$MERGE_HYPHEN") &&
      nxt &&
      (isSpace(text.slice(t.end, nxt.start)) || L === "$MERGE_HYPHEN")
    ) {
      ed.push([t.end, nxt.start, L === "$MERGE_SPACE" ? "" : "-"]);
    } else if (L === "$SPLIT_HYPHEN" && t.text === "-") {
      ed.push([t.start, t.end, " "]);
    } else if (L.startsWith("$SPLIT_") && /^\d+$/.test(L.slice(7))) {
      const k2 = Number(L.slice(7));
      if (k2 > 0 && k2 < t.text.length) ed.push([t.start + k2, t.start + k2, " "]);
    }
  });
  return ed.filter(([s, e, r]) => r !== text.slice(s, e));
}
