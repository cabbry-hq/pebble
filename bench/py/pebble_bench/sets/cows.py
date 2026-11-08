"""COWS-L2H: Spanish essays by university learners, corrected by their instructors.

Source: the UC Davis Corpus of Written Spanish, L2 and Heritage Speakers (Davidson et al.
2020, corpus 2.0), github.com/ucdaviscl/cowsl2h at ``fetch.COWS``, Apache 2.0, read from
``csv/*.csv`` inside the archive. Each row is one essay with up to two corrections made
independently by Spanish instructors. Evaluation only: nothing from it is committed or
reaches training (bench/DATA.md).

How an essay becomes items:

1. **Clean-up.** Drop a byte-order mark, turn no-break spaces into spaces and collapse
   runs of spaces (corrections leave two where a word was deleted). A few texts were saved
   as Mac Roman and read back as Windows-1252 (``ni–a`` for ``niña``); those are repaired,
   and an essay whose text shows that damage next to real accents, so it can't be
   repaired safely, is left out.
2. **Sentences.** Each paragraph is split after ``.``, ``!``, ``?`` or ``…`` (and any
   closing quote). The essay's sentences are aligned to a correction's by a dynamic
   programme over one-to-one, one-to-two, two-to-one and skipped sentences, scored by word
   overlap (``ratio``).
3. **Items.** An item is an essay sentence aligned one-to-one with a changed sentence of
   the first correction, with a word overlap of at least ``MIN_RATIO``: below it the
   instructor rewrote the sentence rather than corrected it. The second correction, when
   the essay has one and the sentence aligns one-to-one there too, is a second reference.
4. **Context.** One sentence either side, from the same paragraph: the essay's on the
   error side, the correction's on the clean side.
5. **Groups.** The student: the bootstrap resamples writers, and all of one student's
   essays share a split.
6. **Sample.** Whole essays in a seeded random order until ``MAX_ITEMS``. About one in five
   essays has a second correction; on those items the two instructors' agreement is
   measured the way a checker is (``agreement``), a human ceiling for the precision here.
"""

import csv
import io
import random
import re
import tarfile
from collections import Counter
from difflib import SequenceMatcher

from .. import items
from ..fetch import fetch
from ..match import _overlap

MIN_RATIO = 0.5
MAX_ITEMS = 5000
MARK = re.compile(r"[‡Žœ]|[a-z][–’][a-rt-z]")  # letters Mac Roman -> Windows-1252 garbles
REAL = re.compile(r"[áéíóúñüÁÉÍÓÚÑ¿¡]")
END = re.compile(r"[.!?…]+[\"'»”’)\]]*(?=\s|$)")
WORD = re.compile(r"\w+")


def tidy(s: str) -> str | None:
    """Clean-up (step 1), or None when the text can't be repaired safely."""
    s = s.replace("﻿", "").replace("\r\n", "\n").replace("\r", "\n").replace(" ", " ")
    if len(MARK.findall(s)) >= 2:
        if REAL.search(s):
            return None
        try:
            s = s.encode("cp1252").decode("mac_roman")
        except UnicodeError:
            return None
        if MARK.search(s):
            return None
    lines = (re.sub(r"[ \t]+", " ", line).strip() for line in s.split("\n"))
    return "\n".join(line for line in lines if line)


def sentences(text: str) -> list[tuple[int, int, int]]:
    """``(paragraph start, sentence start, sentence end)`` for every sentence, in order."""
    out, at = [], 0
    for para in text.split("\n"):
        start = 0
        for m in END.finditer(para):
            if para[start : m.end()].strip():
                out.append((at, at + start, at + m.end()))
            start = m.end()
            while start < len(para) and para[start] == " ":
                start += 1
        if para[start:].strip():
            out.append((at, at + start, at + len(para)))
        at += len(para) + 1
    return out


def ratio(a: str, b: str) -> float:
    return SequenceMatcher(None, WORD.findall(a.lower()), WORD.findall(b.lower()), autojunk=False).ratio()


def align(src: list[str], tgt: list[str]) -> dict[int, tuple[int, float]]:
    """One-to-one beads of the best alignment: source index -> (target index, ratio)."""
    n, m, gap = len(src), len(tgt), 0.3
    best = [[float("-inf")] * (m + 1) for _ in range(n + 1)]
    back: list[list[tuple[int, int] | None]] = [[None] * (m + 1) for _ in range(n + 1)]
    best[0][0] = 0.0
    for i in range(n + 1):
        for j in range(m + 1):
            if best[i][j] == float("-inf"):
                continue
            for di, dj in ((1, 1), (1, 0), (0, 1), (2, 1), (1, 2)):
                ni, nj = i + di, j + dj
                if ni > n or nj > m:
                    continue
                gain = 0.0 if 0 in (di, dj) else ratio(" ".join(src[i:ni]), " ".join(tgt[j:nj])) - gap
                if best[i][j] + gain > best[ni][nj]:
                    best[ni][nj], back[ni][nj] = best[i][j] + gain, (di, dj)
    out, i, j = {}, n, m
    while i or j:
        step = back[i][j]
        if step is None:
            break
        di, dj = step
        if (di, dj) == (1, 1):
            out[i - 1] = (j - 1, ratio(src[i - 1], tgt[j - 1]))
        i, j = i - di, j - dj
    return out


def _context(text: str, sents: list[tuple[int, int, int]], k: int) -> tuple[str, int, int]:
    """The sentence with one neighbour either side from its paragraph: (text, start, end)."""
    para, s, e = sents[k]
    lo = sents[k - 1][1] if k > 0 and sents[k - 1][0] == para else s
    hi = sents[k + 1][2] if k + 1 < len(sents) and sents[k + 1][0] == para else e
    return text[lo:hi], s - lo, e - lo


def rows() -> list[dict]:
    """Every essay with at least one correction, read from the archive without unpacking it."""
    csv.field_size_limit(10**8)
    out = []
    with tarfile.open(fetch("cowsl2h")["cowsl2h.tar.gz"], "r:gz") as tar:
        for member in sorted(tar.getmembers(), key=lambda m: m.name):
            parts = member.name.split("/")
            if not member.isfile() or len(parts) != 3 or parts[1] != "csv" or not parts[2].endswith(".csv"):
                continue
            body = tar.extractfile(member).read().decode("utf-8")
            for r in csv.DictReader(io.StringIO(body)):
                if (r.get("essay") or "").strip() and (r.get("corrected1") or "").strip():
                    out.append(r)
    return out


def essay_items(r: dict, dropped: Counter) -> list[dict]:
    texts = [tidy(r.get(k) or "") for k in ("essay", "corrected1", "corrected2")]
    if texts[0] is None or texts[1] is None:
        dropped["essay: text can't be repaired"] += 1
        return []
    essay, first, second = texts
    if second is None and (r.get("corrected2") or "").strip():
        dropped["second correction: text can't be repaired"] += 1
    es = sentences(essay)
    e_txt = [essay[s:e] for _, s, e in es]
    fs = sentences(first)
    f_txt = [first[s:e] for _, s, e in fs]
    beads = align(e_txt, f_txt)
    beads2: dict[int, tuple[int, float]] = {}
    s_txt: list[str] = []
    if second:
        s_txt = [second[s:e] for _, s, e in sentences(second)]
        beads2 = align(e_txt, s_txt)
    student, prompt, quarter = r["id"].strip(), r["prompt"].strip(), r["quarter"].strip()
    out = []
    for i, sent in enumerate(e_txt):
        if i not in beads:
            dropped["sentence: not aligned one-to-one"] += 1
            continue
        j, rat = beads[i]
        if f_txt[j] == sent:
            continue
        if rat < MIN_RATIO:
            dropped[f"sentence: rewritten (word overlap under {MIN_RATIO})"] += 1
            continue
        others = (s_txt[beads2[i][0]],) if i in beads2 and beads2[i][1] >= MIN_RATIO else ()
        got, notes = items.make(
            "es", f"cows-{student}-{prompt}.{quarter}-{i:02d}", f"cows:{student}", "learner essays",
            {"student": student, "prompt": prompt, "quarter": quarter, "course": r.get("course", "").strip(),
             "sentence": i, "references": 1 + len(others)},
            _context(essay, es, i), _context(first, fs, j), others,
        )
        dropped.update(notes)
        if got is not None:
            out.append(got)
    return out


def agreement(kept: list[dict]) -> dict:
    """The second instructor's edits scored against the first's, like a checker's flags, on
    the locked split the checkers are reported on."""
    both = [it for it in kept if len(it["refs"]) > 1 and it["split"] == "locked"]
    second = confirmed = first = found = 0
    for it in both:
        a, b = it["refs"]
        second += len(b)
        confirmed += sum(any(_overlap(x["start"], x["end"], y["start"], y["end"]) for y in a) for x in b)
        first += len(a)
        found += sum(any(_overlap(y["start"], y["end"], x["start"], x["end"]) for x in b) for y in a)
    return {
        "items": len(both),
        "precision": round(confirmed / second, 4) if second else None,
        "recall": round(found / first, 4) if first else None,
        "note": "Second instructor's edits as flags against the first's: the strict precision and recall a "
                "careful human scores here, on locked items both corrected.",
    }


def measure(kept: list[dict]) -> dict:
    """The set's description and agreement, on the items the build kept."""
    essays = len({(it["source"]["student"], it["source"]["prompt"], it["source"]["quarter"]) for it in kept})
    return {
        "about": f"Sentences from {essays} essays by university learners of Spanish (L2 and heritage), corrected by "
                 "Spanish instructors (COWS-L2H, Apache 2.0), a random sample of whole essays. Instructors also fix "
                 "style, so strict precision runs low: compare it with the instructors' own agreement.",
        "agreement": agreement(kept),
    }


def candidates() -> list[dict]:
    dropped: Counter = Counter()
    found = rows()
    random.Random("pebble-bench:cows").shuffle(found)
    kept: list[dict] = []
    for r in found:
        if len(kept) >= MAX_ITEMS:
            dropped["essay: over the sample size"] += 1
            continue
        kept += essay_items(r, dropped)
    return [{"id": "cows-es", "lang": "es", "domain": "learner essays", "role": "headline", "measure": measure,
             "items": kept, "dropped": dropped}]
