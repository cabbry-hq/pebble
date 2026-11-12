"""Turning a candidate edit into benchmark rows.

Both revisions' wikitext comes from the revisions API, 50 revisions (25 edits) per
request. Every paragraph the edit replaced is compared sentence by sentence; a sentence
pair becomes a row when both sides pass the training jobs' sentence test and the change
is one to three words (no numbers, names, case-only or regional respellings). The row
keeps up to two sentences either side from the same paragraph as context, so the
checkers see running text and the sentence cutter that ships is exercised; only the
middle sentence is scored.
"""

import difflib
import gzip
from collections import Counter
from pathlib import Path

from ..paths import WIKI
from . import api
from .text import MARKUP, acceptable, inside_markup, plain, sentence_spans, word_change

MAX_ROWS_PER_EDIT = 3
CONTEXT = 2  # sentences kept on each side of the scored one


def _reduce_content(j: dict) -> dict:
    out = {}
    for pg in j.get("query", {}).get("pages", []):
        for rv in pg.get("revisions", []):
            c = rv.get("slots", {}).get("main", {}).get("content")
            if isinstance(c, str):
                out[str(rv["revid"])] = c
    return {"content": out}


def _keep(path: Path, text: str) -> None:
    """Write through a temporary name, so an interrupted run never leaves a cut file
    that a later run would read as the revision."""
    tmp = path.with_suffix(".part")
    tmp.write_bytes(gzip.compress(text.encode()))
    tmp.rename(path)


def contents(wiki: str, revids: list[int]) -> dict[int, str]:
    """Wikitext of the given revisions, each cached on its own; at most 50 per request."""
    folder = WIKI / wiki / "rev"
    have: dict[int, str] = {}
    missing = []
    for r in sorted(set(revids)):
        p = folder / f"{r}.txt.gz"
        if p.exists():
            have[r] = gzip.decompress(p.read_bytes()).decode()
        else:
            missing.append(r)
    for k in range(0, len(missing), 50):
        chunk = missing[k : k + 50]
        params = {"action": "query", "prop": "revisions", "rvprop": "ids|content", "rvslots": "main",
                  "revids": "|".join(str(r) for r in chunk)}
        j = api.get(wiki, "content", params, reduce=_reduce_content, store=False)
        if j is None:
            continue  # failed: try again on the next run
        folder.mkdir(parents=True, exist_ok=True)
        for key, text in j.get("content", {}).items():
            _keep(folder / f"{key}.txt.gz", text)
            have[int(key)] = text
        for r in chunk:  # deleted or hidden revisions: remember, so they're not asked again
            if r not in have:
                _keep(folder / f"{r}.txt.gz", "")
                have[r] = ""
    return have


def _context(par: str, spans: list[tuple[int, int]], i: int) -> tuple[str, int, int]:
    """Text around sentence ``i`` (markup-free neighbours only) and its window in it."""
    lo = hi = i
    while lo > 0 and i - lo < CONTEXT and not MARKUP.search(par[spans[lo - 1][0] : spans[lo - 1][1]]):
        lo -= 1
    while hi < len(spans) - 1 and hi - i < CONTEXT and not MARKUP.search(par[spans[hi + 1][0] : spans[hi + 1][1]]):
        hi += 1
    a = spans[lo][0]
    text = par[a : spans[hi][1]]
    return text, spans[i][0] - a, spans[i][1] - a


def rows(old_wt: str, new_wt: str, lang: str, why: Counter) -> list[dict]:
    """Every sentence the edit changed by one to three words, with context."""
    a, b = old_wt.split("\n"), new_wt.split("\n")
    out: list[dict] = []
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(a=a, b=b, autojunk=False).get_opcodes():
        if op == "equal":
            continue
        if op != "replace" or i2 - i1 != j2 - j1:
            why["paragraphs added or removed"] += 1
            continue
        for old, new in zip(a[i1:i2], b[j1:j2]):
            spans = [o for o in difflib.SequenceMatcher(a=old, b=new, autojunk=False).get_opcodes() if o[0] != "equal"]
            if any(inside_markup(old, o[1]) for o in spans) or any(inside_markup(new, o[3]) for o in spans):
                why["change inside markup"] += 1
                continue
            po, pn = plain(old), plain(new)
            if not po or not pn or po == pn:
                why["no text change"] += 1
                continue
            so, sn = sentence_spans(po, lang), sentence_spans(pn, lang)
            to, tn = [po[x:y] for x, y in so], [pn[x:y] for x, y in sn]
            for o in difflib.SequenceMatcher(a=to, b=tn, autojunk=False).get_opcodes():
                if o[0] == "equal":
                    continue
                if o[0] != "replace" or o[2] - o[1] != o[4] - o[3]:
                    why["sentences added, removed or merged"] += 1
                    continue
                for k in range(o[2] - o[1]):
                    bi, ai = o[1] + k, o[3] + k
                    bs, as_ = to[bi], tn[ai]
                    if not acceptable(bs, lang) or not acceptable(as_, lang):
                        why["sentence test"] += 1
                        continue
                    reason = word_change(bs, as_)
                    if reason:
                        why[reason] += 1
                        continue
                    bt, bws, bwe = _context(po, so, bi)
                    at, aws, awe = _context(pn, sn, ai)
                    out.append({"before": {"text": bt, "start": bws, "end": bwe},
                                "after": {"text": at, "start": aws, "end": awe}})
    if len(out) > MAX_ROWS_PER_EDIT:
        why["rows over the per-edit cap"] += len(out) - MAX_ROWS_PER_EDIT
    return out[:MAX_ROWS_PER_EDIT]
