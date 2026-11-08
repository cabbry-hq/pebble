"""Build the benchmark's sets from the mined and downloaded sources.

  uv run --no-sync python -I -m pebble_bench.build [wiki|cows|minimal ...]

Named sources rebuild only their own sets; the other sets keep their last build.

Every set comes from a module in ``sets/`` (Wikipedia, COWS-L2H, the minimal pairs), in
the item shape ``items.py`` describes. Then, for all of them alike: items whose error or
corrected sentence appears in any training data are dropped (``contamination.py``); each
set is written to ``SETS/<id>.jsonl`` with its checksum; ``bench/data/sets.json`` lists the
sets, ``bench/data/<id>.items.tsv`` where each item came from (ids and hashes, no text),
and ``bench/data/build.json`` how many items were dropped and why, and what each set's
contamination check read.

Building again from the same inputs gives the same bytes. A change to any set changes its
checksum, which ``score.py`` refuses under the same ``BENCH_VERSION``.
"""

import datetime
import hashlib
import json
import sys
from collections import Counter

from . import contamination
from .items import window
from .paths import BENCH_VERSION, REPO, SETS
from .sets import cows, minimal, wiki

DATA = REPO / "bench" / "data"
SOURCES = {"wiki": wiki.candidates, "cows": cows.candidates, "minimal": minimal.candidates}


def _listing(s: dict, kept: list[dict]) -> None:
    keys = sorted({k for it in kept for k in it["source"]})
    with (DATA / f"{s['id']}.items.tsv").open("w") as f:
        f.write("\t".join(["id", "group", "split", *keys, "sentence_sha256"]) + "\n")
        for it in kept:
            sha = hashlib.sha256(window(it["sides"]["error"]).encode()).hexdigest()
            cells = [it["id"], it["group"], it["split"], *(str(it["source"].get(k, "")) for k in keys), sha]
            f.write("\t".join(c.replace("\t", " ") for c in cells) + "\n")


def build(only: list[str]) -> None:
    if unknown := sorted(set(only) - SOURCES.keys()):  # a set id here would build nothing
        raise SystemExit(f"no source called {', '.join(unknown)}: name sources ({', '.join(SOURCES)}), or none")
    found: list[dict] = []
    for name, make in SOURCES.items():
        if not only or name in only:
            got = make()
            print(f"{name}: " + ", ".join(f"{s['id']} {len(s['items'])}" for s in got), flush=True)
            found += got

    DATA.mkdir(parents=True, exist_ok=True)
    SETS.mkdir(parents=True, exist_ok=True)
    sentences = {window(side) for s in found for it in s["items"] for side in it["sides"].values()}
    hits = contamination.find(sentences)
    scan = contamination.summary()
    listed, dropped, checks = [], {}, {}
    for s in sorted(found, key=lambda s: s["id"]):
        kept, why = [], Counter(s["dropped"])
        ids = Counter(it["id"] for it in s["items"])
        if max(ids.values(), default=1) > 1:
            raise SystemExit(f"{s['id']}: duplicate item ids {[k for k, v in ids.items() if v > 1][:3]}")
        for it in s["items"]:
            seen = [hits[w] for w in (window(side) for side in it["sides"].values()) if w in hits]
            if seen:
                why[f"in training data ({seen[0]})"] += 1
                continue
            kept.append(it)
        kept.sort(key=lambda it: it["id"])
        body = "".join(json.dumps(it, ensure_ascii=False, sort_keys=True) + "\n" for it in kept)
        part = SETS / f"{s['id']}.jsonl.part"  # a checker may be reading the old file
        part.write_text(body)
        part.rename(SETS / f"{s['id']}.jsonl")
        _listing(s, kept)
        refs = Counter(e["family"] for it in kept for e in it["refs"][0])
        seen = sum(n for k, n in why.items() if k.startswith("in training data"))
        mine = {window(side) for it in s["items"] for side in it["sides"].values()}
        checks[s["id"]] = {"checked on": datetime.date.today().isoformat(), "roots": scan["roots"],
                           "training files": scan["files"], "training chars": scan["chars"],
                           "sentences checked": len(mine), "sentences seen": len(mine & hits.keys()),
                           "items dropped": seen}
        listed.append({
            **{k: v for k, v in s.items() if k not in ("items", "dropped", "measure")},
            **(s["measure"](kept) if "measure" in s else {}),
            "file": f"v{BENCH_VERSION}/sets/{s['id']}.jsonl",
            "sha256": hashlib.sha256(body.encode()).hexdigest(),
            "items": len(kept),
            "locked": sum(it["split"] == "locked" for it in kept),
            "groups": len({it["group"] for it in kept}),
            "locked_groups": len({it["group"] for it in kept if it["split"] == "locked"}),
            "second_refs": sum(len(it["refs"]) > 1 for it in kept),
            "seen_in_training": seen,
            "refs": dict(sorted(refs.items(), key=lambda kv: (-kv[1], kv[0]))),
        })
        dropped[s["id"]] = dict(sorted(why.items(), key=lambda kv: (-kv[1], kv[0])))
        print(f"{s['id']}: {len(kept)} items, {listed[-1]['groups']} groups", flush=True)
    _write(listed, dropped, checks)


def _write(listed: list[dict], dropped: dict, checks: dict) -> None:
    """Merge into ``sets.json`` and ``build.json``, replacing the sets just built."""
    path, bpath = DATA / "sets.json", DATA / "build.json"
    old = json.loads(path.read_text()) if path.exists() else {"version": int(BENCH_VERSION), "sets": []}
    if old["version"] != int(BENCH_VERSION):
        raise SystemExit(f"sets.json is benchmark version {old['version']}, this build is {BENCH_VERSION}")
    new_ids = {s["id"] for s in listed}
    sets = sorted([s for s in old["sets"] if s["id"] not in new_ids] + listed, key=lambda s: s["id"])
    path.write_text(json.dumps({"version": int(BENCH_VERSION), "sets": sets}, indent=1, ensure_ascii=False) + "\n")
    info = json.loads(bpath.read_text()) if bpath.exists() else {}
    info = {"version": int(BENCH_VERSION),
            "dropped": dict(sorted({**info.get("dropped", {}), **dropped}.items())),
            "contamination": dict(sorted({**info.get("contamination", {}), **checks}.items()))}
    bpath.write_text(json.dumps(info, indent=1, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    build(sys.argv[1:])
