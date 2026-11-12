"""The hand-audit sheet: unconfirmed flags for a person to judge, blind.

A flag that the editor's correction doesn't confirm may still be right: editors fix some
errors and leave others. Strict precision counts every such flag as a false alarm, so it
is a floor. The sheet lists a sample of them from the locked split of the headline sets,
in random order and without saying which checker raised them:

  ~/.cache/pebble-bench/v1/audit/sheet.tsv

Fill the ``verdict`` column with ``error`` (the flag is right: something there is wrong),
``fine`` (a false alarm) or ``unsure``, save, and run ``pnpm bench`` again. Verdicts are
kept by a hash of the sentence, span and suggestion in ``bench/data/audit.json``
(committed; no text), so a flag judged once stays judged for every version that raises it.
Judge only what the sheet shows; don't use it to tune a model.

Each run (a system on a set) puts its unconfirmed flags in its own random order and offers
the sheet the first ones not yet judged. Its estimate counts only the longest stretch from
the start of that order that is all judged: a random sample of its own flags. A verdict
reached through another version's sample still counts when the flag comes up in this
run's stretch, but flags several versions raise are never over-represented in any one
estimate.
"""

import csv
import hashlib
import json
import random
from collections import Counter

from .paths import BENCH_VERSION, CACHE, REPO

SHEET = CACHE / f"v{BENCH_VERSION}" / "audit" / "sheet.tsv"
VERDICTS = REPO / "bench" / "data" / "audit.json"
PER_RUN = 30  # flags per run offered at once: enough for an estimate (30 judged)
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
    for run, flags in sorted(by_run.items()):
        random.Random(f"pebble-bench:audit:{run}").shuffle(flags)
    # Each run's next unjudged flags, taken a rank at a time across runs, so what fits on
    # the sheet extends every run's judged stretch from its start.
    queues = [[u for u in flags if key(u) not in verdicts][:PER_RUN] for _, flags in sorted(by_run.items())]
    fresh: list[dict] = []
    room = max(0, MAX_OPEN - len(pending))
    for rank in range(PER_RUN):
        for u in (q[rank] for q in queues if rank < len(q)):
            if len(fresh) < room and (k := key(u)) not in on_sheet:
                on_sheet.add(k)
                fresh.append({"key": k, "lang": u["lang"], "sentence": _marked(u), "suggestion": u["fix"] or "",
                              "verdict": "", "note": ""})
    random.Random("pebble-bench:audit:order").shuffle(fresh)
    rows_out = pending + fresh
    SHEET.parent.mkdir(parents=True, exist_ok=True)
    with SHEET.open("w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=COLUMNS, delimiter="\t", extrasaction="ignore")
        w.writeheader()
        w.writerows(rows_out)
    VERDICTS.parent.mkdir(parents=True, exist_ok=True)
    VERDICTS.write_text(json.dumps(dict(sorted(verdicts.items())), indent=0) + "\n")

    counts: dict[str, dict[str, Counter]] = {}
    for (system, set_id), flags in sorted(by_run.items()):
        c = Counter()
        for u in flags:  # the judged stretch from the start of the run's own order
            if (v := verdicts.get(key(u))) is None:
                break
            c[v] += 1
        if c:
            counts.setdefault(system, {})[set_id] = c
    return {"sheet": str(SHEET), "open": len(rows_out), "judged": len(verdicts),
            "counts": {s: {k: dict(c) for k, c in v.items()} for s, v in counts.items()}}
