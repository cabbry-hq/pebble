"""Wikitext to plain text, sentence spans and the one-to-three-word edit filter.

Ported from Pebble's ml jobs (``realfix.py``, ``realfix_en.py``, ``corpora.py``) so the
benchmark extracts real edits the same way the earlier real-correction sets did, with
three changes: sentences keep their exact characters (the checkers see the text as
written, not normalised); each sentence keeps its paragraph as context with its offsets;
and a template that renders words leaves a mark (``HOLE``) instead of nothing, so no
scored sentence is missing words its writer wrote.
"""

import difflib
import html
import re
import unicodedata

WORD = re.compile(r"[0-9A-Za-zÀ-ÖØ-öø-ÿ]+(?:['’][A-Za-zÀ-ÖØ-öø-ÿ]+)*")
BAD_CHARS = re.compile(r"[|=*_#<>{}\[\]\\/@~^]")
MARKUP = re.compile(r"[\[\]{}<>|=]")

# A boundary: whitespace after . ! ? (optionally closed by a quote or bracket) and before
# a capital or an opening mark. The closing mark stays with the sentence it closes.
BOUNDARY = {
    "en": re.compile(r"(?:(?<=[.!?])|(?<=[.!?][\"')\]]))\s+(?=[\"'A-Z])"),
    "es": re.compile(r"(?:(?<=[.!?])|(?<=[.!?][\"'»)\]]))\s+(?=[\"'«¿¡A-ZÁÉÍÓÚÑ])"),
}
ABBREV_END = {
    "en": re.compile(
        r"\b(?:Mr|Mrs|Ms|Dr|St|Jr|Sr|vs|etc|No|Nos|Inc|Ltd|Co|Corp|Gen|Col|Lt|Sgt|Capt|Rev|"
        r"Prof|Gov|Sen|Rep|Fr|Mt|Ft|approx|ca|al|e\.g|i\.e|U\.S|U\.K|[A-Z])\.$"
    ),
    "es": re.compile(
        r"\b(?:Sr|Sra|Srta|Dr|Dra|D|Dña|Ud|Uds|Vd|Vds|St|Sto|Sta|Prof|Gral|Cap|Lic|Ing|etc|"
        r"núm|pág|cap|vol|aprox|art|Av|EE\.\s?UU|[A-ZÁÉÍÓÚÑ])\.$"
    ),
}
LATIN_ES = re.compile(r"^[\sA-Za-z0-9ÁÉÍÓÚÜÑáéíóúüñ.,;:¿?¡!\"'«»()\-%$€ºª°]+$")
OLD_SPELLING_ES = re.compile(
    r"(?<![\wÁÉÍÓÚÑáéíóúñ])(?:á|é|ó|ú|fué|fuí|dió|vió|dí|ví|fuése)(?![\wÁÉÍÓÚÑáéíóúñ])", re.I
)
_INLINE_TAGS = re.compile(r"</?(?:small|big|sup|sub|span|nowiki|abbr|i|b|u|s|em|strong)\b[^>]*>", re.I)

# Templates that render a footnote mark, a citation or a maintenance tag, never words of
# the sentence: they go wherever they are.
SILENT = {
    "sfn", "sfnp", "sfnm", "sfnmp", "efn", "efn-ua", "efn-lr", "efn-lg", "efn-la", "notetag", "refn", "r", "rp",
    "ref label", "note label", "harv", "harvp",
    "citation needed", "cn", "fact", "clarify", "clarification needed", "when", "who", "which", "whom", "by whom",
    "according to whom", "dubious", "disputed inline", "vague", "failed verification", "verification needed",
    "page needed", "pages needed", "better source needed", "better source", "self-published inline",
    "unreliable source?", "primary source inline", "third-party inline", "dead link", "full citation needed",
    "original research inline", "specify", "definition needed", "year needed",
    "cita requerida", "cr", "citarequerida", "demostrar",
}
# Any other template renders words ({{convert|5|km}}, {{lang|fr|…}}, {{siglo|XVI}}). Inside
# a sentence it leaves this mark, which no sentence passes with and which ends the context,
# so no checker reads a hole the writer never left. Between two sentences it just goes.
HOLE = "<template>"
_ENDS_SENTENCE = re.compile(r"[.!?][\"'”’»)\]]*\s*$")
_STARTS_SENTENCE = re.compile(r"\s*$|\s+[\"'«¿¡A-ZÁÉÍÓÚÑ]|\s*\{\{")  # where BOUNDARY would cut
_TRAILING_TEMPLATES = re.compile(r"(?:\{\{[^{}]*\}\}\s*)+$")


def _template(m: re.Match) -> str:
    """What an innermost ``{{…}}`` leaves in the plain text."""
    if m.group()[2:-2].split("|", 1)[0].strip().replace("_", " ").lower() in SILENT:
        return ""
    before = _TRAILING_TEMPLATES.sub("", m.string[: m.start()])  # its neighbours go in the same pass
    if _ENDS_SENTENCE.search(before) and _STARTS_SENTENCE.match(m.string, m.end()):
        return ""
    return HOLE


def inside_markup(text: str, p: int) -> bool:
    """Whether position ``p`` of a wikitext line is inside a link, template, comment or ref."""
    before = text[:p]
    if before.count("[[") > before.count("]]") or before.count("{{") > before.count("}}"):
        return True
    if before.rfind("<!--") > before.rfind("-->"):
        return True
    last_ref = max(before.rfind("<ref"), before.rfind("<REF"))
    if last_ref > max(before.rfind("</ref>"), before.rfind("/>")):
        return True
    return before.count("[http") > before.count("]")


def plain(wikitext: str) -> str | None:
    """One wikitext line as plain text, or None for file and category lines."""
    s = re.sub(r"<!--.*?-->", "", wikitext, flags=re.S)
    s = re.sub(r"<ref[^>/]*/>", "", s, flags=re.I)
    s = re.sub(r"<ref[^>]*>.*?</ref>", "", s, flags=re.I | re.S)
    for _ in range(5):
        s = re.sub(r"\{\{[^{}]*\}\}", _template, s)
    if re.search(r"\[\[(?:File|Image|Archivo|Imagen|Category|Categoría|Anexo):", s, re.I):
        return None
    s = re.sub(r"\[\[[^|\]]*\|([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\[\[([^\]]*)\]\]", r"\1", s)
    s = re.sub(r"\[https?://\S+ ([^\]]*)\]", r"\1", s)
    s = s.replace("'''", "").replace("''", "")
    s = re.sub(r"<br\s*/?>", " ", _INLINE_TAGS.sub("", s), flags=re.I)
    s = re.sub(r"^[*#:;]+\s*", "", s.strip())
    s = html.unescape(s).replace(" ", " ")
    s = re.sub(r"\s+([,.;:!?])", r"\1", " ".join(s.split()))  # space left by a removed ref
    return unicodedata.normalize("NFC", s)


def sentence_spans(text: str, lang: str) -> list[tuple[int, int]]:
    """Sentence (start, end) offsets in ``text``; no cut after a known abbreviation."""
    spans, start = [], 0
    for m in BOUNDARY[lang].finditer(text):
        if ABBREV_END[lang].search(text[start : m.start()]):
            continue
        spans.append((start, m.start()))
        start = m.end()
    spans.append((start, len(text)))
    return [(a, b) for a, b in spans if b > a]


def acceptable(s: str, lang: str) -> bool:
    """The training jobs' clean_sentence test, as a yes/no on the sentence as written."""
    t = s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"')
    t = t.replace("—", " - ").replace("–", "-").replace("…", "...")
    if BAD_CHARS.search(t) or MARKUP.search(t):
        return False
    if lang == "en" and not t.isascii():
        return False
    if lang == "es":
        if not LATIN_ES.match(t) or OLD_SPELLING_ES.search(t):
            return False
        if t.count("«") != t.count("»") or t.count("(") != t.count(")"):
            return False
    if not 5 <= len(WORD.findall(t)) <= 40:
        return False
    if t.count('"') % 2 == 1:
        return False
    if not (t[:1].isupper() or t[:1] in "\"«¿¡"):
        return False
    return sum(c.isdigit() for c in t) <= 6 and t[-1:] in ".!?\"')»"


def _variant_key(w: str) -> str:
    w = w.lower().replace("’", "'")
    for a, b in (("isation", "ization"), ("ise", "ize"), ("yse", "yze"), ("our", "or"), ("tre", "ter"),
                 ("ogue", "og"), ("ence", "ense"), ("lled", "led"), ("lling", "ling"), ("ae", "e"), ("oe", "e")):
        w = w.replace(a, b)
    return w


def word_change(before: str, after: str) -> str | None:
    """Why a sentence pair is not a one-to-three-word correction, or None when it is."""
    bw = [m.group() for m in WORD.finditer(before)]
    aw = [m.group() for m in WORD.finditer(after)]
    sm = difflib.SequenceMatcher(a=bw, b=aw, autojunk=False)
    n = 0
    for op, i1, i2, j1, j2 in sm.get_opcodes():
        if op == "equal":
            continue
        n += max(i2 - i1, j2 - j1)
        changed = bw[i1:i2] + aw[j1:j2]
        if any(any(c.isdigit() for c in w) for w in changed):
            return "number"
        if i1 > 0 and j1 > 0 and any(w[:1].isupper() for w in changed):
            return "name"
        if " ".join(bw[i1:i2]).lower() == " ".join(aw[j1:j2]).lower():
            return "case"
        if i2 - i1 == j2 - j1 == 1 and _variant_key(bw[i1]) == _variant_key(aw[j1]):
            return "regional spelling"
    if n == 0:
        return "no word changed"
    return None if n <= 3 else "more than three words"
