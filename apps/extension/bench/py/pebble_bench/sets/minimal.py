"""Generated minimal pairs: diagnostics, never in the headline.

* **BLiMP** (Warstadt et al. 2020, CC BY 4.0): English sentences generated from a grammar,
  each in a grammatical and an ungrammatical version that differ in one word. We take the
  six subject-verb agreement paradigms and the eight determiner-noun agreement ones, a
  seeded sample of ``PER_PARADIGM`` pairs from each.
* **MultiBLiMP 1.0** (Jumelet et al. 2025, CC BY 4.0), Spanish: real sentences from the
  AnCora treebank with one verb or participle swapped to the wrong person, number or
  gender. All 2,541 pairs.

Each pair is one item (and one group): the wrong sentence is the error side, the right
one the clean side, and the item's ``label`` is its paradigm. They are scored by pair, as
BLiMP is: right when the wrong sentence gets a flag and the right one none. An agreement
mistake can be fixed at either end ("The women talks" by ``woman`` or by ``talk``), so
whether a flag lands on the word the pair happens to change says little. The errors are
made by a program, not a writer, so these sets say whether a checker knows a pattern,
not how often it helps anyone.
"""

import ast
import csv
import json
import random
import re
from collections import Counter

from .. import items
from ..fetch import BLIMP_DET, BLIMP_SVA, fetch

PER_PARADIGM = 250


def blimp() -> list[dict]:
    files = fetch("blimp")
    out = []
    for name, uids, about in (
        ("blimp-en-sva", BLIMP_SVA, "BLiMP's six subject-verb agreement paradigms"),
        ("blimp-en-det", BLIMP_DET, "BLiMP's eight determiner-noun agreement paradigms"),
    ):
        s = {"id": name, "lang": "en", "domain": "generated pairs", "role": "diagnostic",
             "about": f"{about}, {PER_PARADIGM} seeded pairs each: sentences generated from a grammar, one word "
                      "changed. Says whether a checker knows the pattern, not how often it helps.",
             "items": [], "dropped": Counter()}
        for uid in uids:
            pairs = [json.loads(line) for line in open(files[f"{uid}.jsonl"], encoding="utf-8")]
            for p in random.Random(f"pebble-bench:{uid}").sample(pairs, PER_PARADIGM):
                bad, good = p["sentence_bad"], p["sentence_good"]
                got, notes = items.make(
                    "en", f"blimp-{uid}-{p['pairID']}", f"blimp:{uid}:{p['pairID']}", "generated pairs",
                    {"uid": uid, "pairID": p["pairID"]}, (bad, 0, len(bad)), (good, 0, len(good)), label=uid,
                )
                s["dropped"].update(notes)
                if got is not None:
                    s["items"].append(got)
        out.append(s)
    return out


def _words(s: str) -> list[str]:
    return s.split(" ")


def _swap(row: dict) -> tuple[str, str] | str:
    """The original sentence and its wrong version, or why there's none.

    MultiBLiMP's ``sen`` is the treebank's tokens joined back, so contractions come out
    split (``de el`` for ``del``), which is itself a mistake a checker should flag. We
    use the treebank's original text instead and make the same one-word swap in it.
    """
    sen, wrong = _words(row["sen"]), _words(row["wrong_sen"])
    if len(sen) != len(wrong):
        return "wrong sentence has a different word count"
    diff = [i for i, (a, b) in enumerate(zip(sen, wrong)) if a != b]
    if len(diff) != 1:
        return "not exactly one word swapped"
    k = diff[0]
    old, new = sen[k], wrong[k]
    # The swapped word may carry punctuation ("estaban."): keep only the word.
    m = re.match(r"^(\W*)(\w+)(\W*)$", old)
    m2 = re.match(r"^(\W*)(\w+)(\W*)$", new)
    if not m or not m2 or m.group(1, 3) != m2.group(1, 3):
        return "swapped word isn't one word"
    old_w, new_w = m.group(2), m2.group(2)
    text = ast.literal_eval(row["metadata"]).get("text") or ""
    pattern = re.compile(rf"(?<!\w){re.escape(old_w)}(?!\w)")
    before = " ".join(sen[:k] + [m.group(1)])
    nth = len(pattern.findall(before))
    found = list(pattern.finditer(text))
    if len(found) != len(pattern.findall(row["sen"])) or nth >= len(found):
        return "swapped word not found once-for-once in the original text"
    at = found[nth]
    return text, text[: at.start()] + new_w + text[at.end() :]


def multiblimp() -> list[dict]:
    path = fetch("multiblimp")["spa.tsv"]
    csv.field_size_limit(10**8)
    s = {"id": "multiblimp-es", "lang": "es", "domain": "generated pairs", "role": "diagnostic",
         "about": "MultiBLiMP's Spanish pairs: real treebank sentences with one verb or participle swapped to the "
                  "wrong person, number or gender (subject-verb and subject-participle agreement).",
         "items": [], "dropped": Counter()}
    seen: set[str] = set()
    with open(path, encoding="utf-8", newline="") as f:
        for row in csv.DictReader(f, delimiter="\t"):
            got = _swap(row)
            if isinstance(got, str):
                s["dropped"][got] += 1
                continue
            good, bad = got
            sid = ast.literal_eval(row["metadata"])["sent_id"]
            item_id = f"multiblimp-{items.key(sid, row['phenomenon'], bad)}"
            if item_id in seen:
                s["dropped"]["same pair listed twice"] += 1
                continue
            seen.add(item_id)
            item, notes = items.make(
                "es", item_id, f"multiblimp:{sid}", "generated pairs",
                {"sent_id": sid, "phenomenon": row["phenomenon"], "features": row["feature_vals"]},
                (bad, 0, len(bad)), (good, 0, len(good)), label=row["phenomenon"],
            )
            s["dropped"].update(notes)
            if item is not None:
                s["items"].append(item)
    return [s]


def candidates() -> list[dict]:
    return blimp() + multiblimp()
