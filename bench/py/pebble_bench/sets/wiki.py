"""Wikipedia: sentences editors corrected, mined by ``wiki/mine.py``.

Reads ``WORK/wiki-<lang>.rows.jsonl`` and gives one set per language and stratum. An item
is one corrected sentence; its context is the paragraph around it, before the edit on the
error side and after it on the clean side. The group is the article. Wikipedia gives one
reference: the editor's.

Mining skips articles a model trained on, but training jobs keep adding articles while it
runs, so the build checks every row again against the lists as they are now
(``exclude.py``).
"""

import json
from collections import Counter

from .. import classify, exclude, items
from ..paths import WORK

ABOUT = {
    "fix": "Sentences editors corrected in edits whose summary says typo, grammar, copyedit or wording "
           "(2021-07 to 2026-09), sampled at random moments.",
    "small": "Sentences changed by edits of at most 3 bytes in the 29 days before 2026-11-07, kept when an "
             "edit is a grammar family: per-family recall and the clean side only.",
}


def item(row: dict, lang: str) -> tuple[dict | None, list[str]]:
    b, a = row["before"], row["after"]
    before, after = b["text"][b["start"] : b["end"]], a["text"][a["start"] : a["end"]]
    return items.make(
        lang, f"w{lang}-{row['revid']}-{items.key(before, after)}", f"wiki:{lang}:{row['title']}", "wikipedia",
        {k: row[k] for k in ("title", "revid", "parentid", "timestamp")},
        (b["text"], b["start"], b["end"]), (a["text"], a["start"], a["end"]),
    )


def candidates() -> list[dict]:
    taxonomy = classify._taxonomy()
    ex = exclude.build()
    titles, used = set(ex["titles"]), set(ex["revids"])
    out: dict[str, dict] = {}
    for lang in ("en", "es"):
        rows_file = WORK / f"wiki-{lang}.rows.jsonl"
        if not rows_file.exists():
            print(f"{rows_file} is missing: run pebble_bench.wiki.mine --wiki {lang} first")
            continue
        grammar = set(taxonomy[lang]["grammar_families"])
        for line in rows_file.open():
            row = json.loads(line)
            stratum = row["stratum"]
            name = f"wiki-{lang}-{stratum}"
            s = out.setdefault(name, {
                "id": name, "lang": lang, "domain": "wikipedia", "stratum": stratum,
                "role": "headline" if stratum == "fix" else "families", "about": ABOUT[stratum],
                "items": [], "dropped": Counter(),
            })
            if row["title"] in titles or row["revid"] in used or row["parentid"] in used:
                s["dropped"]["article trained on since mining, or edit used by realfix"] += 1
                continue
            got, notes = item(row, lang)
            s["dropped"].update(notes)
            if got is None:
                continue
            if stratum == "small" and not any(e["family"] in grammar for e in got["refs"][0]):
                s["dropped"]["small: no grammar family"] += 1
                continue
            s["items"].append(got)
    return list(out.values())
