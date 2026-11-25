"""Reference edits: where a correction changed a sentence, and what kind of change it was.

English edits come from ERRANT 3.0.2 (spaCy en_core_web_sm 3.8); Spanish ones from
ERRANT's alignment and merging with ``classify_es`` as the classifier (es_core_news_sm
3.8). Each edit gets three spans:

* ``start``/``end``: the changed words in the original sentence, used to match flags. A
  missing word has no words of its own, so its span is the word on either side of the gap:
  a checker marks a neighbour when something is missing;
* ``cstart``/``cend``: the same in the corrected sentence (the words put in, or the
  neighbours of a removed word), used to spot a checker undoing the correction;
* ``a0``/``a1`` with ``cor``: everything between the unchanged words on either side
  (spaces included) and its replacement, so applying every edit rebuilds the corrected
  sentence exactly (checked for every item).

Every edit also gets a ``family``, the category the report groups by: ``CONF`` (a swap
inside one of the confusion sets the models target), ``SVA`` (verb agreement), Spanish
``ACC:VERB``, ``ACC``, ``GN`` and ``MORPH``, else ERRANT's category without the operation (``DET``,
``PREP``, ``NOUN:NUM``, ``SPELL``...).
"""

import json
from functools import cache
from pathlib import Path

from . import classify_es

# The confusion sets that define the CONF family, frozen with the benchmark version: the
# union of the registered models' sets when version 1 was built (all versions share them).
TAXONOMY = Path(__file__).parent / "taxonomy.json"


@cache
def _taxonomy() -> dict:
    return json.loads(TAXONOMY.read_text())


@cache
def annotator(lang: str):
    import errant
    import spacy
    from errant.annotator import Annotator
    from errant.en import merger as en_merger

    if lang == "en":
        return errant.load("en", spacy.load("en_core_web_sm", disable=["ner"]))
    classify_es.CONFUSION_SETS[:] = _taxonomy()["es"]["confusion_sets"]
    return Annotator("es", spacy.load("es_core_news_sm", disable=["ner"]), en_merger, classify_es)


def _norm(s: str) -> str:
    return s.lower().replace("’", "'").strip()


def family(lang: str, etype: str, orig: str, cor: str) -> str:
    sets = _taxonomy()[lang]["confusion_sets"]
    o, c = _norm(orig), _norm(cor)
    if o != c and any(o in s and c in s for s in sets):
        return "CONF"
    cat = etype.split(":", 1)[1] if ":" in etype else etype
    if cat == "VERB:SVA":
        return "SVA"
    return cat


def apply(text: str, edits: list[dict]) -> str:
    out, at = [], 0
    for e in sorted(edits, key=lambda e: (e["a0"], e["a1"])):
        if e["a0"] < at:
            raise ValueError("overlapping edits")
        out += [text[at : e["a0"]], e["cor"]]
        at = e["a1"]
    return "".join(out) + text[at:]


def _regions(doc, text: str, i: int, j: int) -> tuple[int, int]:
    """Text between the unchanged words around tokens [i, j): what an edit replaces."""
    lo = doc[i - 1].idx + len(doc[i - 1]) if i > 0 else 0
    hi = doc[j].idx if j < len(doc) else len(text)
    if i == 0 and j > 0:
        lo = doc[0].idx
    return lo, hi


def _join_confusions(ann, o, c, found: list, lang: str) -> list:
    """One more merging rule on top of ERRANT's: two touching edits that together swap
    confusion-set members become one (porque → por + qué, your → you + 're), so the
    family is CONF however the tokeniser cut the words."""
    from errant.edit import Edit

    out: list = []
    for e in found:
        prev = out[-1] if out else None
        if prev is not None and (prev.o_end, prev.c_end) == (e.o_start, e.c_start):
            both = (o[prev.o_start : e.o_end].text, c[prev.c_start : e.c_end].text)
            if family(lang, "R:OTHER", *both) == "CONF":
                out[-1] = ann.classify(Edit(o, c, [prev.o_start, e.o_end, prev.c_start, e.c_end]))
                continue
        out.append(e)
    return out


def edits(orig: str, cor: str, lang: str) -> list[dict] | None:
    """Typed char-level edits turning ``orig`` into ``cor``; None if they don't rebuild it.

    See the module docstring for the spans. Adjacent edits share a boundary: each one's
    region starts where the previous one's ends.
    """
    ann = annotator(lang)
    o, c = ann.parse(orig, tokenise=True), ann.parse(cor, tokenise=True)
    out: list[dict] = []
    last_o = last_c = 0
    for e in _join_confusions(ann, o, c, ann.annotate(o, c), lang):
        a0, a1 = _regions(o, orig, e.o_start, e.o_end)
        c0, c1 = _regions(c, cor, e.c_start, e.c_end)
        a0, c0 = max(a0, last_o), max(c0, last_c)
        last_o, last_c = a1, c1
        if e.o_end > e.o_start:
            start, end = o[e.o_start].idx, o[e.o_end - 1].idx + len(o[e.o_end - 1])
        else:
            left, right = o[max(e.o_start - 1, 0)], o[min(e.o_start, len(o) - 1)]
            start, end = left.idx, right.idx + len(right)
        if e.c_end > e.c_start:
            cstart, cend = c[e.c_start].idx, c[e.c_end - 1].idx + len(c[e.c_end - 1])
        else:
            left, right = c[max(e.c_start - 1, 0)], c[min(e.c_start, len(c) - 1)]
            cstart, cend = left.idx, right.idx + len(right)
        fix = cor[cstart:cend] if e.c_end > e.c_start else ""
        changed = orig[start:end] if e.o_end > e.o_start else ""
        out.append({
            "start": start, "end": end, "cstart": cstart, "cend": cend, "a0": a0, "a1": a1, "cor": cor[c0:c1],
            "orig": changed, "fix": fix, "ins": e.o_end == e.o_start, "type": e.type,
            "family": family(lang, e.type, changed, fix),
        })
    try:
        rebuilt = apply(orig, out)
    except ValueError:
        return None
    if rebuilt != cor and " ".join(rebuilt.split()) != " ".join(cor.split()):
        return None
    return out


def flag_type(text: str, start: int, end: int, fix: str, lang: str) -> tuple[str, str]:
    """ERRANT type and family of a checker's suggestion, judged like a reference edit."""
    cor = text[:start] + fix + text[end:]
    if cor == text:
        return "NOOP", "NOOP"
    found = edits(text, cor, lang) or []
    hit = [e for e in found if e["a0"] <= max(start, end) and e["a1"] >= start] or found
    if not hit:
        return "UNK", "UNK"
    e = hit[0]
    return e["type"], e["family"]
