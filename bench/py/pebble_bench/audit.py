"""The hand-audit sheet: unconfirmed flags for a person to judge, blind.

A flag that the editor's correction doesn't confirm may still be right: editors fix some
errors and leave others. Strict precision counts every such flag as a false alarm, so it
is a floor. The sheet lists a sample of them from the locked split, in random order and
without saying which checker raised them:

  ~/.cache/pebble-bench/v1/audit/sheet.tsv

Fill the ``verdict`` column with ``error`` (the flag is right: something there is wrong),
``fine`` (a false alarm) or ``unsure``, save, and run ``pnpm bench`` again. Verdicts are
kept by a hash of the sentence, span and suggestion in ``bench/data/audit.json``
(committed; no text), so a flag judged once stays judged for every version that raises it.
Judge only what the sheet shows; don't use it to tune a model.
"""

import csv
import hashlib
import json
import random
from collections import Counter

from .paths import BENCH_VERSION, CACHE, REPO

SHEET = CACHE / f"v{BENCH_VERSION}" / "audit" / "sheet.tsv"
VERDICTS = REPO / "bench" / "data" / "audit.json"
PER_RUN = 12  # new flags sampled per system and set
MAX_OPEN = 150  # unjudged rows on the sheet at once
VALID = {"error", "fine", "unsure"}
COLUMNS = ["key", "lang", "sentence", "suggestion", "verdict", "note"]


def key(u: dict) -> str:
    raw = f"{u['lang']}\x1f{u['text']}\x1f{u['start']}\x1f{u['end']}\x1f{u['fix']}"
    return hashlib.sha256(raw.encode()).hexdigest()[:20]


def _marked(u: dict) -> str:
    t = u["text"]
    return f"{t[: u['start']]}[[{t[u['start'] : u['end']]}]]{t[u['end'] :]}"


def _read_sheet() -> list[dict]:
    if not SHEET.exists():
        return []
    with SHEET.open(newline="") as f:
        return list(csv.DictReader(f, delimiter="\t"))


def update(unconfirmed: list[dict]) -> dict:
    """Collect verdicts from the sheet, add new rows to it, and count verdicts per run."""
    verdicts: dict[str, str] = json.loads(VERDICTS.read_text()) if VERDICTS.exists() else {}
    rows = _read_sheet()
    for r in rows:
        v = (r.get("verdict") or "").strip().lower()
        if v in VALID:
            verdicts[r["key"]] = v
    pending = [r for r in rows if r["key"] not in verdicts]
    on_sheet = {r["key"] for r in pending}

    by_run: dict[tuple[str, str], list[dict]] = {}
    for u in unconfirmed:
        by_run.setdefault((u["system"], u["set"]), []).append(u)
    fresh: list[dict] = []
    for run, flags in sorted(by_run.items()):
        rng = random.Random(f"pebble-bench:audit:{run}")
        rng.shuffle(flags)
        took = 0
        for u in flags:
            k = key(u)
            if took >= PER_RUN or k in verdicts or k in on_sheet:
                continue
            on_sheet.add(k)
            fresh.append({"key": k, "lang": u["lang"], "sentence": _marked(u), "suggestion": u["fix"] or "",
                          "verdict": "", "note": ""})
            took += 1
    random.Random("pebble-bench:audit:order").shuffle(fresh)
    rows_out = pending + fresh[: max(0, MAX_OPEN - len(pending))]
    SHEET.parent.mkdir(parents=True, exist_ok=True)
    with SHEET.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS, delimiter="\t", extrasaction="ignore")
        w.writeheader()
        w.writerows(rows_out)
    VERDICTS.parent.mkdir(parents=True, exist_ok=True)
    VERDICTS.write_text(json.dumps(dict(sorted(verdicts.items())), indent=0) + "\n")

    counts: dict[str, dict[str, Counter]] = {}
    for u in unconfirmed:
        v = verdicts.get(key(u))
        if v:
            counts.setdefault(u["system"], {}).setdefault(u["set"], Counter())[v] += 1
    return {"sheet": str(SHEET), "open": len(rows_out), "judged": len(verdicts),
            "counts": {s: {k: dict(c) for k, c in v.items()} for s, v in counts.items()}}
