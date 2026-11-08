// Which error family an edit belongs to. Mirrors classify() in ml/pebble_ml/gec_family.py;
// the word lists come from family.json (written by gec_export from that file).

const isW = (x) => /^[\p{L}\p{N}]/u.test(x);
const eqArr = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
const subset = (arr, set) => arr.every((x) => set.has(x));

// A regularised past ("taked", "catched", "runned") keeps the lemma's letters.
const stemFits = (stem, lemma) => stem.length >= 3 && (lemma.startsWith(stem) || stem.startsWith(lemma));

export function createClassifier(fam, infl) {
  const S = (k) => new Set(fam[k]);
  const ARTICLES = S("articles"),
    PREPS = S("preps"),
    FUNC = S("func"),
    MODALS = S("modals"),
    BE = S("be"),
    DEM = S("dem"),
    AUX = S("aux"),
    NONFINITE_BEFORE = S("nonfinite_before"),
    NOUN_BEFORE = S("noun_before"),
    COMPARATIVE_IRREG = S("comparative_irreg");
  const ITS = new Set(["its", "it's"]);
  const FUNC_ALL = new Set([...FUNC, ...ARTICLES, ...PREPS]);
  const CONF_OF = new Map(Object.entries(fam.conf_of).map(([k, v]) => [k, new Set(v)]));
  const AGR = fam.agr_groups.map((g) => new Set(g));
  const PHRASES = new Set(fam.phrases.map(([a, b]) => JSON.stringify([a, b])));

  const comparative = (w) => {
    if (!w) return false;
    w = w.toLowerCase();
    return COMPARATIVE_IRREG.has(w) || (w.length >= 5 && (w.endsWith("er") || w.endsWith("est")));
  };
  const near = (a, b) => {
    if (Math.abs(a.length - b.length) > 1 || Math.min(a.length, b.length) < 4) return false;
    let i = 0;
    while (i < Math.min(a.length, b.length) && a[i] === b[i]) i++;
    return a.slice(i + 1) === b.slice(i + 1) || a.slice(i + 1) === b.slice(i) || a.slice(i) === b.slice(i + 1);
  };

  return function classify(SRC, TGT, prev, nxt) {
    const s = SRC.map((x) => x.toLowerCase()),
      t = TGT.map((x) => x.toLowerCase());
    const st = [...s, ...t];
    const p = (prev || "").toLowerCase(),
      n = (nxt || "").toLowerCase();
    if (!st.some(isW)) return "punct";
    if (eqArr(s, t)) return "case";
    if (eqArr(s.filter(isW), t.filter(isW))) return "punct";
    if (s.length && t.length && subset(st, ITS)) return "its";
    if (!t.length && s.length === 1 && (s[0] === "more" || s[0] === "most") && comparative(nxt)) return "double_degree";
    if (!t.length && s.length === 1 && (p === s[0] || n === s[0])) return "repeated";
    const sa = s.filter((x) => !ARTICLES.has(x)),
      ta = t.filter((x) => !ARTICLES.has(x));
    if (subset(st, ARTICLES) || (st.length && eqArr(sa, ta) && ta.length)) return "articles";
    if (s.length && t.length && subset(st, DEM)) return "noun_number";
    const vs = st.filter((x) => !AUX.has(x));
    if (vs.length && st.length > 2 && vs.every((x) => infl.sameVerb(vs[0], x))) return "verb_form";
    if (s.length === 1 && t.length === 1) {
      const a = s[0],
        b = t[0];
      if (CONF_OF.get(a)?.has(b)) return "confusables";
      if (a === "of" && b === "have" && MODALS.has(p)) return "confusables";
      if (AGR.some((g) => g.has(a) && g.has(b))) return "agreement";
      if (BE.has(a) && BE.has(b)) return "verb_form";
      let verb = infl.sameVerb(a, b);
      const noun = infl.sameNoun(a, b);
      if (verb && noun) verb = !(NOUN_BEFORE.has(p) || infl.adj.has(p) || p.endsWith("'s") || /^\p{Nd}+$/u.test(p));
      if (verb) {
        const fa = infl.verbOf.get(a).indexOf(a),
          fb = infl.verbOf.get(b).indexOf(b);
        const vbz = (fa === 0 && fb === 1) || (fa === 1 && fb === 0);
        return vbz && !NONFINITE_BEFORE.has(p) ? "agreement" : "verb_form";
      }
      if (noun) return "noun_number";
      if (
        infl.verbOf.has(b) &&
        !infl.verbOf.has(a) &&
        a.endsWith("ed") &&
        a.slice(0, 2) === b.slice(0, 2) &&
        infl.verbOf.get(b)[0] !== b &&
        stemFits(a.slice(0, -2), infl.verbOf.get(b)[0])
      )
        return "verb_form";
      if (
        !infl.verbOf.has(a) &&
        !infl.verbOf.has(b) &&
        (b === a + "s" || b === a + "es" || a === b + "s" || a === b + "es")
      )
        return "noun_number";
    }
    if (s.length <= 1 && t.length <= 1 && subset(st, PREPS)) {
      const w = st[0];
      const base = infl.verbOf.has(n) && infl.verbOf.get(n)[0] === n;
      if (
        w === "to" &&
        (!s.length || !t.length) &&
        (MODALS.has(p) || BE.has(n) || (base && (!infl.nounOf.has(n) || infl.verbOf.has(p))))
      )
        return "function_words";
      return "prepositions";
    }
    const js = s.join("").replaceAll("-", ""),
      jt = t.join("").replaceAll("-", "");
    if (s.length !== t.length && (js === jt || ((s.length === 1 || t.length === 1) && near(js, jt)))) return "spacing";
    if (PHRASES.has(JSON.stringify([s, t]))) return "phrases";
    if ((!s.length || !t.length) && subset(st, FUNC_ALL)) return "function_words";
    return "other";
  };
}
