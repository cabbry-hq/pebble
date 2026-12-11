"""Benchmark sentences that a model may have trained on.

Training text is every text file under the training caches and each model job's checkout
(``ROOTS``: corpora, teacher output, real-fix rows, prepared data, and the sets, reports
and code a job's developers read while choosing a model; models, checkpoints, logs,
predictions and installed packages are skipped). A benchmark sentence counts as seen when

* its normalised form (NFKC, casefolded, words only) equals a normalised training
  sentence, line or field, however short, or
* it shares a run of ``N`` = 13 words with any training text (only sentences of 13 words
  or more can: a shorter one is caught by the first test alone).

Results are cached per training file under ``WORK/contamination/``, with the file's path,
size and modification time, the ``SCAN`` version of the reading rules it was read under,
and every list of benchmark sentences it was read for. A cached result answers only while
the file and the rules are unchanged, and then for any sentences it was ever read for, so
sets built in separate passes share the cache and ``tripwire`` reads only files that are
new or changed since the build: run before scoring, it reports benchmark sentences that
newer training data has since taken in.
"""

import bz2
import gzip
import hashlib
import json
import os
import re
import unicodedata
from collections.abc import Iterator
from multiprocessing import Pool
from pathlib import Path

from .exclude import TRAIN_CACHES, WORKTREES
from .paths import WORK

N = 13
SCAN = 2  # bump when the reading rules change, so no file's cached answer outlives them
JOBS = 2  # the machine is shared with training jobs
# Where training data lives: the three training caches and the `ml/` folder of every model
# job's worktree (a job's real-correction sets and reports sit there, beside its code), or
# the folders listed (":"-separated) in PEBBLE_BENCH_TRAIN_ROOTS instead.
ROOTS = [Path(p) for p in os.environ.get("PEBBLE_BENCH_TRAIN_ROOTS", "").split(os.pathsep) if p] or [
    *TRAIN_CACHES, *sorted(WORKTREES.glob("*/ml"))
]
SKIP_DIRS = {"checkpoints", "hf", "base", "size-check", "export", "src", "logs", "preds", ".git",
             "artifacts", "node_modules", ".venv", "__pycache__", ".ruff_cache", ".pytest_cache"}
SKIP_SUFFIXES = {".pkl", ".onnx", ".pt", ".bin", ".safetensors", ".log", ".sh", ".npy", ".npz", ".lock",
                 ".wasm", ".so", ".pth", ".ckpt", ".model", ".zip", ".tar", ".data"}
CACHE = WORK / "contamination"
WORD = re.compile(r"\w+")
PIECES = re.compile(r"(?<=[.!?])\s+|\t|\n")


def words(s: str) -> list[str]:
    return WORD.findall(unicodedata.normalize("NFKC", s).casefold())


def norm(s: str) -> str:
    return " ".join(words(s))


def training_files() -> list[Path]:
    out = []
    for root in ROOTS:
        for dirpath, dirnames, filenames in os.walk(root):
            dirnames[:] = sorted(d for d in dirnames if d not in SKIP_DIRS)
            for name in sorted(filenames):
                p = Path(dirpath) / name
                if not ({s.lower() for s in p.suffixes} & SKIP_SUFFIXES):
                    out.append(p)
    return out


def _walk(x) -> Iterator[str]:
    if isinstance(x, str):
        yield x
    elif isinstance(x, dict):
        for v in x.values():
            yield from _walk(v)
    elif isinstance(x, list):
        for v in x:
            yield from _walk(v)


def strings(path: Path) -> Iterator[str]:
    """Every piece of text in a training file."""
    suffixes = [s.lower() for s in path.suffixes]
    if ".parquet" in suffixes:
        import pyarrow as pa
        import pyarrow.parquet as pq

        f = pq.ParquetFile(path)
        cols = [x.name for x in f.schema_arrow if pa.types.is_string(x.type) or pa.types.is_large_string(x.type)]
        for batch in f.iter_batches(columns=cols, batch_size=2048):
            for col in batch.columns:
                yield from (v for v in col.to_pylist() if v)
        return
    opener = gzip.open if suffixes[-1:] == [".gz"] else bz2.open if suffixes[-1:] == [".bz2"] else open
    with opener(path, "rt", encoding="utf-8", errors="replace") as f:
        if ".json" in suffixes:  # one document, maybe pretty-printed
            try:
                yield from _walk(json.load(f))
                return
            except ValueError:
                f.seek(0)
        for line in f:
            if line[:1] in "{[":
                try:
                    yield from _walk(json.loads(line))
                    continue
                except ValueError:
                    pass
            yield line


_keys: set[str] = set()
_grams: dict[str, dict[tuple, list[str]]] = {}


def _init(keys: set[str], grams: dict) -> None:
    global _keys, _grams
    _keys, _grams = keys, grams


def _scan(path: Path) -> tuple[str, dict[str, str], int]:
    hits: dict[str, str] = {}
    size = 0
    for s in strings(path):
        size += len(s)
        for piece in (s, *PIECES.split(s)):
            k = norm(piece)
            if k in _keys:
                hits.setdefault(k, f"same sentence in {path.name}")
        w = words(s)
        for i in range(len(w) - N + 1):
            g = _grams.get(w[i])
            if g:
                owners = g.get(tuple(w[i : i + N]))
                for k in owners or ():
                    hits.setdefault(k, f"{N} words in common with {path.name}")
    return str(path), hits, size


def _index(sentences: set[str]) -> tuple[set[str], dict, str]:
    keys = {norm(s) for s in sentences}
    grams: dict[str, dict[tuple, list[str]]] = {}
    for k in keys:
        w = k.split()
        for i in range(len(w) - N + 1):
            grams.setdefault(w[i], {}).setdefault(tuple(w[i : i + N]), []).append(k)
    digest = hashlib.sha256("\n".join(sorted(keys)).encode()).hexdigest()[:16]
    return keys, grams, digest


def _cache_file(path: Path) -> Path:
    return CACHE / f"{hashlib.sha1(str(path).encode()).hexdigest()[:20]}.json"


_looked_for: dict[str, set[str]] = {}


def _keys_of(digest: str) -> set[str]:
    if digest not in _looked_for:
        f = CACHE / f"keys-{digest}.json"
        _looked_for[digest] = set(json.loads(f.read_text())) if f.exists() else set()
    return _looked_for[digest]


_covered: dict[tuple, bool] = {}


def _covers(digests: tuple[str, ...], keys: set[str], digest: str) -> bool:
    """Whether files read for these sentence lists answer for ``keys`` (memoised: many
    files share the same lists)."""
    if (digests, digest) not in _covered:
        _covered[(digests, digest)] = keys <= set().union(*(_keys_of(d) for d in digests))
    return _covered[(digests, digest)]


def _shown(root: Path) -> str:
    """A root as the report records it: under the home folder it starts with `~`, so no one's home path lands in the repo."""
    try:
        return "~/" + root.resolve().relative_to(Path.home()).as_posix()
    except ValueError:
        return str(root)


def _scan_all(sentences: set[str], quiet: bool = False) -> tuple[dict[str, str], list[str], dict]:
    """Seen benchmark sentences (normalised -> where), files scanned this time, totals."""
    keys, grams, digest = _index(sentences)
    CACHE.mkdir(parents=True, exist_ok=True)
    if not (CACHE / f"keys-{digest}.json").exists():
        (CACHE / f"keys-{digest}.json").write_text(json.dumps(sorted(keys)))
    todo, total = [], {"files": 0, "chars": 0, "roots": [_shown(r) for r in ROOTS]}
    by_file: dict[str, dict[str, str]] = {}  # what each file holds, merged in path order below
    for p in training_files():
        st = p.stat()
        sig = {"path": str(p), "size": st.st_size, "mtime_ns": st.st_mtime_ns, "scan": SCAN}
        cached = json.loads(_cache_file(p).read_text()) if _cache_file(p).exists() else None
        if cached and any(cached.get(k) != v for k, v in sig.items()):
            cached = None  # the file changed, or was read under older rules: its answers don't hold
        if cached and _covers(tuple(cached.get("digests", [])), keys, digest):
            by_file[str(p)] = {k: v for k, v in cached["hits"].items() if k in keys}
            total["files"] += 1
            total["chars"] += cached["chars"]
        else:
            todo.append((p, sig, cached))
    if todo and not quiet:
        print(f"contamination: reading {len(todo)} training files ({sum(s['size'] for _, s, _ in todo) / 1e6:.0f} MB)")
    known = {str(p): (sig, old) for p, sig, old in todo}
    with Pool(JOBS, initializer=_init, initargs=(keys, grams)) as pool:
        for n, (path, found, chars) in enumerate(pool.imap_unordered(_scan, [p for p, _, _ in todo], chunksize=4)):
            sig, old = known[path]
            entry = {**sig, "digests": [*(old or {}).get("digests", []), digest], "chars": chars,
                     "hits": {**(old or {}).get("hits", {}), **found}}
            _cache_file(Path(path)).write_text(json.dumps(entry))
            by_file[path] = found
            total["files"] += 1
            total["chars"] += chars
            if not quiet and (n + 1) % 200 == 0:
                seen = len(set().union(*by_file.values()))
                print(f"  {n + 1}/{len(todo)} files, {seen} sentences seen so far", flush=True)
    hits: dict[str, str] = {}
    for path in sorted(by_file):  # the first file by path names where a sentence was seen, however
        for k, why in by_file[path].items():  # the reading was split between cache and workers
            hits.setdefault(k, why)
    return hits, [str(p) for p, _, _ in todo], total


_last: dict = {}


def find(sentences: set[str]) -> dict[str, str]:
    """Which of these sentences any training file contains: sentence -> why."""
    hits, _, total = _scan_all(sentences)
    by_norm: dict[str, list[str]] = {}
    for s in sentences:
        by_norm.setdefault(norm(s), []).append(s)
    out = {s: why for k, why in hits.items() for s in by_norm.get(k, [])}
    kinds = {"same sentence": 0, f"{N} words in common": 0}
    for why in hits.values():
        kinds["same sentence" if why.startswith("same sentence") else f"{N} words in common"] += 1
    _last.clear()
    _last.update({**total, "sentences checked": len(sentences), "sentences seen": len(out), "by test": kinds})
    return out


def summary() -> dict:
    return dict(_last)


def tripwire(sentences: set[str]) -> dict:
    """Re-check before scoring: training files added since the build may hold set sentences."""
    hits, scanned, total = _scan_all(sentences, quiet=True)
    by_norm = {norm(s) for s in sentences}
    return {"files": total["files"], "new or changed files": len(scanned),
            "sentences seen": sum(1 for k in hits if k in by_norm)}
