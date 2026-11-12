"""One benchmark item, the same shape for every set.

An item is one sentence with a mistake and its correction:

* ``sides.error``: the text the checker reads (the sentence and some context), and the
  sentence's ``window`` in it;
* ``sides.clean``: the corrected text and its window;
* ``refs``: references, each a list of typed edits (``classify.edits``) in error-side
  offsets. The first reference is the one the clean side shows, and only its edits carry
  ``cstart``/``cend`` (clean-side offsets); further references come from other
  correctors and only widen what counts as a confirmed flag;
* ``label`` (generated pairs only): the paradigm the source says the error belongs to;
* ``group``: what the bootstrap resamples (an article, a student, a generated pair). The
  group also decides the ``split``: ``open`` (30% of groups, free to read while
  developing) or ``locked`` (the headline numbers; don't read it).

Every offset is in UTF-16 code units, like JavaScript string indices, which is what the
checkers report.
"""

import hashlib

from . import classify

OPEN_SHARE = 0.3


def u16(text: str, i: int) -> int:
    """UTF-16 offset of code point ``i``."""
    return i + sum(1 for ch in text[:i] if ord(ch) > 0xFFFF)


def split_of(group: str) -> str:
    h = int(hashlib.sha256(f"pebble-bench:split:{group}".encode()).hexdigest()[:8], 16)
    return "open" if h / 2**32 < OPEN_SHARE else "locked"


def window(side: dict) -> str:
    """The window's text (offsets are UTF-16)."""
    raw = side["text"].encode("utf-16-le")
    s, e = side["window"]
    return raw[2 * s : 2 * e].decode("utf-16-le")


def key(*parts: str) -> str:
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()[:10]


def _shift(found: list[dict], etext: str, es: int, ctext: str | None, cs: int) -> list[dict]:
    """Edits from sentence offsets to UTF-16 offsets in the item's texts."""
    out = []
    for e in found:
        x = {k: e[k] for k in ("orig", "fix", "cor", "ins", "type", "family")}
        for k in ("start", "end", "a0", "a1"):
            x[k] = u16(etext, es + e[k])
        if ctext is not None:
            for k in ("cstart", "cend"):
                x[k] = u16(ctext, cs + e[k])
        out.append(x)
    return out


def make(lang: str, item_id: str, group: str, domain: str, source: dict, error: tuple[str, int, int],
         clean: tuple[str, int, int], others: tuple[str, ...] = (), label: str | None = None
         ) -> tuple[dict | None, list[str]]:
    """An item, or None, and notes on what was dropped (empty when nothing was).

    ``error`` and ``clean`` are ``(text, start, end)`` with the window in code points;
    ``others`` are other correctors' versions of the error window; ``label`` is the kind of
    error when the source names it (a generated pair's paradigm).
    """
    et, es, ee = error
    ct, cs, ce = clean
    before, after = et[es:ee], ct[cs:ce]
    found = classify.edits(before, after, lang)
    if found is None:
        return None, ["edits don't rebuild the correction"]
    if not found:
        return None, ["no edit after tokenising"]
    refs, notes = [_shift(found, et, es, ct, cs)], []
    for other in others:
        more = classify.edits(before, other, lang)
        if more is None:
            notes.append("second reference dropped: its edits don't rebuild it")
            continue
        refs.append(_shift(more, et, es, None, 0))
    return {
        **({"label": label} if label else {}),
        "id": item_id,
        "group": group,
        "split": split_of(group),
        "domain": domain,
        "source": source,
        "sides": {
            "error": {"text": et, "window": [u16(et, es), u16(et, ee)]},
            "clean": {"text": ct, "window": [u16(ct, cs), u16(ct, ce)]},
        },
        "refs": refs,
    }, notes
