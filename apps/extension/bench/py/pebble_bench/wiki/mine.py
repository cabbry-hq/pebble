"""Mine real corrections from one Wikipedia's revision history.

  uv run --no-sync python -I -m pebble_bench.wiki.mine --wiki en --fix 600 --small 40

Reads ``--fix`` random moments of all-revisions listings and ``--small`` moments of
recent changes (see ``discover.py``), fetches both revisions of every candidate and
writes the rows to ``~/.cache/pebble-bench/v1/work/wiki-<wiki>.rows.jsonl`` with a
``.stats.json`` of why candidates and sentences were dropped. Everything fetched is
cached, so a re-run with the same arguments makes no requests, and a larger ``--fix``
only fetches the new moments.
"""

import argparse
import json
import random
import time
from collections import Counter

from .. import exclude
from ..paths import WORK
from . import api
from .discover import listing, moments, why_not
from .extract import contents, rows

BATCH = 25  # edits per content request (50 revisions, the API's cap)
MAX_ROWS_PER_TITLE = 6


def run(wiki: str, n_fix: int, n_small: int) -> None:
    ex = exclude.build()
    titles, used = set(ex["titles"]), set(ex["revids"])
    plan = [("fix", m) for m in moments(wiki, "fix", n_fix)] + [("small", m) for m in moments(wiki, "small", n_small)]
    random.Random(f"pebble-bench:{wiki}:plan").shuffle(plan)
    why: Counter = Counter()
    seen: set[int] = set()
    pending: list[dict] = []
    out: dict[str, dict] = {}  # before-sentence -> row (one row per sentence)
    per_title: Counter = Counter()
    dest = WORK / f"wiki-{wiki}.rows.jsonl"
    started = time.time()

    def process(batch: list[dict]) -> None:
        texts = contents(wiki, [x for c in batch for x in (c["parentid"], c["revid"])])
        for c in batch:
            old, new = texts.get(c["parentid"]), texts.get(c["revid"])
            if not old or not new:
                why[f"{c['stratum']}: revision unavailable"] += 1
                continue
            got = rows(old, new, wiki, why)
            why[f"{c['stratum']}: edits with rows"] += bool(got)
            for r in got:
                key = r["before"]["text"][r["before"]["start"] : r["before"]["end"]]
                if key in out or per_title[c["title"]] >= MAX_ROWS_PER_TITLE:
                    why["duplicate sentence or article cap"] += 1
                    continue
                per_title[c["title"]] += 1
                meta = {k: c[k] for k in ("title", "pageid", "revid", "parentid", "timestamp", "comment", "stratum")}
                out[key] = {"wiki": wiki, **meta, **r}

    def save() -> None:
        dest.parent.mkdir(parents=True, exist_ok=True)
        with dest.with_suffix(".part").open("w") as f:
            for r in sorted(out.values(), key=lambda r: (r["revid"], r["before"]["start"])):
                f.write(json.dumps(r, ensure_ascii=False) + "\n")
        dest.with_suffix(".part").rename(dest)
        stats = {"wiki": wiki, "fix moments": n_fix, "small moments": n_small, "rows": len(out),
                 "rows by stratum": Counter(r["stratum"] for r in out.values()), "dropped": dict(why.most_common()),
                 "requests": api.stats, "excluded titles": len(titles), "excluded revisions": len(used)}
        dest.with_name(dest.name.replace(".rows.jsonl", ".stats.json")).write_text(json.dumps(stats, indent=1))

    for i, (stratum, moment) in enumerate(plan):
        for r in listing(wiki, stratum, moment):
            if r["revid"] in seen:
                continue
            seen.add(r["revid"])
            reason = why_not(r, wiki, stratum, titles, used)
            if reason:
                why[f"{stratum}: {reason}"] += 1
                continue
            pending.append({**r, "stratum": stratum})
            why[f"{stratum}: candidates"] += 1
        while len(pending) >= BATCH:
            process(pending[:BATCH])
            pending = pending[BATCH:]
        if i % 20 == 19:
            save()
            mins = (time.time() - started) / 60
            print(f"  {wiki}: {i + 1}/{len(plan)} listings, {len(out)} rows, {api.stats}, {mins:.0f} min", flush=True)
    process(pending)
    save()
    print(f"{wiki}: {len(out)} rows -> {dest}", flush=True)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--wiki", choices=["en", "es"], required=True)
    ap.add_argument("--fix", type=int, default=600, help="all-revisions listings (500 edits each)")
    ap.add_argument("--small", type=int, default=40, help="recent-changes listings (500 edits each)")
    a = ap.parse_args()
    run(a.wiki, a.fix, a.small)


if __name__ == "__main__":
    main()
