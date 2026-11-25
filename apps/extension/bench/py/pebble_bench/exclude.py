"""What the benchmark must never contain.

* Articles any Pebble model trained on: every Wikipedia title in the ml jobs' data
  (``doc`` fields ``wiki:<title>``), their API caches, the GEC job's title list and the
  Wikipedia dump shard it read. Mining skips these articles altogether.
* Edits that earlier real-correction sets (``realfix``) already used: those sets informed
  model choices, so their revisions are excluded by id (and their sentences by the
  contamination scan, ``contamination.py``).

The lists are rebuilt when any source file changes (size or mtime), since training jobs
keep adding data while the benchmark runs.
"""

import glob
import json
import re
from pathlib import Path

from .paths import WORK

HOME = Path.home()
TRAIN_CACHES = [HOME / ".cache" / n for n in ("pebble-ml", "pebble-ml-es", "pebble-ml-gec")]
WORKTREES = HOME / ".t3" / "worktrees" / "dyslexia"
_DOC = re.compile(rb'"doc":\s*"wiki:((?:[^"\\]|\\.)*)"')
_TITLE = re.compile(rb'"title":\s*"((?:[^"\\]|\\.)*)"')
_REVID = re.compile(rb'"(?:revid|old_revid|parentid|rev)":\s*(\d+)')


def _unescape(raw: bytes) -> str:
    return json.loads(b'"' + raw + b'"')


def _sources() -> dict[str, list[Path]]:
    jsonl = [p for c in TRAIN_CACHES for p in c.rglob("*.jsonl")]
    api = [p for c in TRAIN_CACHES for p in c.glob("**/wiki_api*/*.json")]
    realfix_dirs = [c / "realfix" for c in TRAIN_CACHES if (c / "realfix").exists()]
    # Listings of recent changes ("rc") name every edit of the month; only the edits a set
    # fetched or kept count as used.
    realfix = [p for d in realfix_dirs for p in d.rglob("*.json") if "rc" not in p.relative_to(d).parts]
    realfix += [Path(p) for p in glob.glob(str(WORKTREES / "*" / "ml" / "results" / "realfix" / "*.jsonl"))]
    realfix += [p for p in jsonl if p.name == "real.jsonl" or "realfix" in p.parts]
    lists = [p for c in TRAIN_CACHES for p in c.rglob("train_titles.txt")]
    parquet = [p for c in TRAIN_CACHES for p in c.rglob("*.parquet")]
    return {"jsonl": jsonl, "api": api, "realfix": realfix, "lists": lists, "parquet": parquet}


def _fingerprint(files: dict[str, list[Path]]) -> str:
    rows = sorted(f"{p}:{p.stat().st_size}:{int(p.stat().st_mtime)}" for ps in files.values() for p in ps)
    return str(hash("\n".join(rows)))


def build() -> dict:
    """Training titles and realfix revision ids, cached in the work folder."""
    files = _sources()
    dest = WORK / "exclude.json"
    fp = _fingerprint(files)
    if dest.exists():
        have = json.loads(dest.read_text())
        if have.get("fingerprint") == fp:
            return have
    titles: set[str] = set()
    for p in files["jsonl"]:
        with p.open("rb") as f:
            for line in f:
                m = _DOC.search(line, 0, 4000)
                if m:
                    titles.add(_unescape(m.group(1)))
    for p in files["api"]:
        try:
            pages = json.loads(p.read_text()).get("query", {}).get("pages", {})
        except (json.JSONDecodeError, UnicodeDecodeError):
            continue
        for pg in pages.values() if isinstance(pages, dict) else pages:
            if pg.get("title"):
                titles.add(pg["title"])
    for p in files["lists"]:
        titles |= {t.strip() for t in p.read_text().splitlines() if t.strip()}
    for p in files["parquet"]:
        import pyarrow.parquet as pq

        if "title" in pq.read_schema(p).names:
            titles |= set(pq.read_table(p, columns=["title"]).column("title").to_pylist())
    revids: set[int] = set()
    realfix_titles: set[str] = set()
    for p in files["realfix"]:
        data = p.read_bytes()
        revids |= {int(x) for x in _REVID.findall(data)}
        if p.suffix == ".jsonl":
            realfix_titles |= {_unescape(t) for t in _TITLE.findall(data)}
        if p.parent.name == "diff" and p.stem.isdigit():
            revids.add(int(p.stem))
    out = {
        "fingerprint": fp,
        "titles": sorted(titles | realfix_titles),
        "revids": sorted(revids),
        "counts": {"training titles": len(titles), "realfix titles": len(realfix_titles), "realfix revisions": len(revids)},
        "files": {k: len(v) for k, v in files.items()},
    }
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_suffix(".part")  # a miner starting meanwhile reads the old list whole
    part.write_text(json.dumps(out, ensure_ascii=False))
    part.rename(dest)
    return out


if __name__ == "__main__":
    print(json.dumps(build()["counts"]))
