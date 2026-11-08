"""Edit types for Spanish, in ERRANT's form (``R:``/``M:``/``U:`` + category).

ERRANT has no Spanish classifier, so this module plays that part for ERRANT's own
alignment and (universal-POS) merging rules. Categories, checked in this order:

* ``ORTH``: case only.
* ``WO``: the same words in another order (ERRANT's English rule).
* ``CONF``: the two sides are members of one confusion set (tu/tú, porque/por qué, a
  ver/haber...), judged with a word of context either side for two-word units.
* ``ACC:VERB`` / ``ACC``: the words differ only in accents, on a verb (llego/llegó) or
  on anything else (publico/público).
* ``VERB:SVA``: one verb form for another of the same lemma, differing in person or
  number but not tense or mood (fue/fueron).
* ``VERB:FORM``: another form of the same verb (tense, mood, non-finite).
* ``GN``: a determiner, adjective, noun or pronoun of the same lemma, differing in gender
  or number (los/las, bonito/bonita).
* ``MORPH``: one word for another with the same stem and another ending (deliciosa/
  deliciosas, habla/hablas, estudio/estudié) that the tagger couldn't place in ``GN`` or a
  verb family. The small Spanish model often mislemmatises learner words (deliciosa:
  "deliciós"), so these are agreement or tense slips of a kind left undecided, not
  misspellings. A plural misspelt (animals/animales) stays ``SPELL``.
* ``SPELL``: a one-word change of at most two letters that none of the above explains.
* otherwise the part of speech (``DET``, ``PREP``, ``PRON``, ``PUNCT``, ``VERB``,
  ``NOUN``, ``ADJ``, ``ADV``, ``CONJ``) or ``OTHER``.
"""

import re
import unicodedata

CONFUSION_SETS: list[list[str]] = []  # filled from the registered Spanish models' labels


def strip_accents(s: str) -> str:
    return "".join(ch for ch in unicodedata.normalize("NFD", s) if unicodedata.category(ch) != "Mn")


def _pos(tokens) -> str:
    pos = {t.pos_ for t in tokens}
    for name, tags in (("PUNCT", {"PUNCT"}), ("DET", {"DET"}), ("PREP", {"ADP"}), ("PRON", {"PRON"}),
                       ("VERB", {"VERB", "AUX"}), ("NOUN", {"NOUN", "PROPN"}), ("ADJ", {"ADJ"}),
                       ("ADV", {"ADV"}), ("CONJ", {"CCONJ", "SCONJ"})):
        if pos and pos <= tags:
            return name
    return "OTHER"


def _same_set(a: str, b: str) -> bool:
    a, b = a.lower(), b.lower()
    return a != b and any(a in s and b in s for s in CONFUSION_SETS)


def is_confusion(edit) -> bool:
    """Whether the edit swaps confusion-set members, allowing one word of context."""
    o, c = edit.o_toks, edit.c_toks
    od, cd = o.doc, c.doc
    if _same_set(edit.o_str, edit.c_str):
        return True
    for lo, hi in ((1, 0), (0, 1)):
        os_, oe, cs, ce = edit.o_start - lo, edit.o_end + hi, edit.c_start - lo, edit.c_end + hi
        if os_ < 0 or cs < 0 or oe > len(od) or ce > len(cd):
            continue
        if _same_set(od[os_:oe].text, cd[cs:ce].text):
            return True
    return False


_ENDING = re.compile(r"^(.{2,}?)(os|as|es|o|a|e|s)?$")


def inflected(x: str, y: str) -> bool:
    """Whether two words are one stem with different endings, other than -s/-es."""
    x, y = strip_accents(x.lower()), strip_accents(y.lower())
    mx, my = _ENDING.match(x), _ENDING.match(y)
    if x == y or not (mx and my) or mx.group(1) != my.group(1):
        return False
    return {mx.group(2) or "", my.group(2) or ""} != {"s", "es"}


def _morph(t, feat: str) -> str:
    return ",".join(t.morph.get(feat))


def _levenshtein(a: str, b: str) -> int:
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        cur = [i]
        for j, cb in enumerate(b, 1):
            cur.append(min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (ca != cb)))
        prev = cur
    return prev[-1]


def category(edit) -> str:
    o, c = edit.o_toks, edit.c_toks
    if not o:
        return _pos(c)
    if not c:
        return _pos(o)
    if edit.o_str.lower() == edit.c_str.lower():
        return "ORTH"
    if len(o) > 1 and sorted(t.lower_ for t in o) == sorted(t.lower_ for t in c):
        return "WO"
    if is_confusion(edit):
        return "CONF"
    if strip_accents(edit.o_str.lower()) == strip_accents(edit.c_str.lower()):
        return "ACC:VERB" if any(t.pos_ in ("VERB", "AUX") for t in list(o) + list(c)) else "ACC"
    if len(o) == len(c) == 1:
        a, b = o[0], c[0]
        verbs = {a.pos_, b.pos_} <= {"VERB", "AUX"}
        if verbs and a.lemma_.lower() == b.lemma_.lower():
            same_tense = _morph(a, "Tense") == _morph(b, "Tense") and _morph(a, "Mood") == _morph(b, "Mood")
            agreement = _morph(a, "Person") != _morph(b, "Person") or _morph(a, "Number") != _morph(b, "Number")
            return "VERB:SVA" if same_tense and agreement else "VERB:FORM"
        nominal = {a.pos_, b.pos_} <= {"DET", "ADJ", "NOUN", "PRON", "PROPN"}
        if nominal and a.lemma_.lower() == b.lemma_.lower() and (
            _morph(a, "Gender") != _morph(b, "Gender") or _morph(a, "Number") != _morph(b, "Number")
        ):
            return "GN"
        if inflected(a.text, b.text):
            return "MORPH"
        x, y = edit.o_str.lower(), edit.c_str.lower()
        if min(len(x), len(y)) >= 3 and _levenshtein(x, y) <= 2 and a.pos_ != "PUNCT":
            return "SPELL"
    po, pc = _pos(o), _pos(c)
    return po if po == pc else "OTHER"


def classify(edit):
    """ERRANT's classifier interface: sets ``edit.type``."""
    op = "M" if not edit.o_toks else "U" if not edit.c_toks else "R"
    if not edit.o_toks and not edit.c_toks:
        edit.type = "UNK"
    else:
        edit.type = f"{op}:{category(edit)}"
    return edit
