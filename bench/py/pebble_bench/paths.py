"""Where the benchmark keeps its data. Nothing here is committed: datasets stay in the cache."""

import os
from pathlib import Path

#: Bumped whenever the data or the scoring changes; every registered system is then re-run.
BENCH_VERSION = "1"

CACHE = Path(os.environ.get("PEBBLE_BENCH_CACHE", Path.home() / ".cache" / "pebble-bench"))
RAW = CACHE / "raw"  # downloads, exactly as fetched (checksummed)
WIKI = CACHE / "wiki"  # MediaWiki API responses, one file per request
SETS = CACHE / f"v{BENCH_VERSION}" / "sets"  # built benchmark items, one JSONL per set
WORK = CACHE / f"v{BENCH_VERSION}" / "work"  # intermediate files of the build

REPO = Path(__file__).resolve().parents[3]
