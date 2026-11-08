"""The committed record of every score: ``bench/history.jsonl``, one line per system and set.

Append-only. A line is added the first time a system (by its checksum) is scored on a set
under one benchmark version, scoring code and shipping code; the headline (locked split)
metrics go in it as ``[value, low, high, n]``. Scoring the same combination again must
give the same numbers, or nothing is written: the run isn't deterministic and its numbers
can't be trusted. Changing the scoring or the sets without bumping ``BENCH_VERSION`` is
refused too, since old and new lines would no longer measure the same thing.
"""

import json
import os
from datetime import UTC, datetime
from pathlib import Path

from .paths import REPO

HISTORY = Path(os.environ.get("PEBBLE_BENCH_HISTORY", REPO / "bench" / "history.jsonl"))
KEY = ("bench", "scoring", "code", "system", "checksum", "set", "set_sha256")


def load() -> list[dict]:
    if not HISTORY.exists():
        return []
    return [json.loads(line) for line in HISTORY.read_text().splitlines() if line.strip()]


def _key(e: dict) -> tuple:
    return tuple(e[k] for k in KEY)


def _rounded(m: dict) -> dict:
    r = lambda x: None if x != x else round(x, 6)  # noqa: E731  (NaN -> null)
    return {k: [r(v["value"]), r(v["lo"]), r(v["hi"]), v["n"]] for k, v in sorted(m.items())}


def append(results: dict) -> int:
    entries = load()
    version, scoring = results["version"], results["scoring"][:16]
    changed = {e["scoring"] for e in entries if e["bench"] == version and e["scoring"] != scoring}
    if changed:
        raise SystemExit(
            f"The scoring or the sets changed since benchmark version {version} was first recorded "
            f"(scoring {sorted(changed)} -> {scoring}). Bump BENCH_VERSION in bench/py/pebble_bench/paths.py "
            "and run every system again."
        )
    known = {_key(e): e for e in entries}
    systems = {s["id"]: s for s in results["systems"]}
    sets = {s["id"]: s for s in results["sets"]}
    today = datetime.now(UTC).strftime("%Y-%m-%d")
    new = []
    for sid, per_set in sorted(results["scores"].items()):
        s = systems[sid]
        for set_id, splits in sorted(per_set.items()):
            entry = {
                "date": today, "bench": version, "scoring": scoring, "code": results["code"][:16],
                "commit": results["commit"], "system": sid, "kind": s["kind"], "lang": s["lang"],
                "checksum": s["checksum"][:16], "system_date": s["date"], "ships": s["ships"],
                "set": set_id, "set_sha256": sets[set_id]["sha256"][:16],
                "metrics": _rounded(splits["locked"]),
            }
            old = known.get(_key(entry))
            if old is None:
                new.append(entry)
            elif old["metrics"] != entry["metrics"]:
                diff = sorted(k for k in entry["metrics"] if old["metrics"].get(k) != entry["metrics"][k])
                raise SystemExit(f"{sid} on {set_id} scored differently from its recorded run ({diff[:5]}): not deterministic")
    if new:
        HISTORY.parent.mkdir(parents=True, exist_ok=True)
        with HISTORY.open("a") as f:
            for e in new:
                f.write(json.dumps(e, sort_keys=True) + "\n")
    return len(new)
