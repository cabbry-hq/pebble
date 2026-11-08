"""Download the public datasets, pinned to one commit or revision and checked by checksum.

  uv run --no-sync python -I -m pebble_bench.fetch

Each source goes to its own folder under ``RAW``. The first download records its sha256 in
``bench/data/sources.json`` (committed); every later one must match it, so the sets can be
rebuilt byte for byte. Files are only ever read as data, never run.
"""

import hashlib
import json
import sys
import urllib.request

from .paths import RAW, REPO

SOURCES_JSON = REPO / "bench" / "data" / "sources.json"
UA = "pebble-grammar-bench/1.0 (offline evaluation set builder)"

COWS = "ebb11724f258f3ed377a27ed34f08897a8e5639c"
BLIMP = "3e56b06fcabca9b30822fc66435fca6b1aa40bb1"
MULTIBLIMP = "de923efa8d2483d6b13364ee68e65308e990a991"
BLIMP_SVA = ["distractor_agreement_relational_noun", "distractor_agreement_relative_clause",
             "irregular_plural_subject_verb_agreement_1", "irregular_plural_subject_verb_agreement_2",
             "regular_plural_subject_verb_agreement_1", "regular_plural_subject_verb_agreement_2"]
BLIMP_DET = ["determiner_noun_agreement_1", "determiner_noun_agreement_2", "determiner_noun_agreement_irregular_1",
             "determiner_noun_agreement_irregular_2", "determiner_noun_agreement_with_adjective_1",
             "determiner_noun_agreement_with_adj_2", "determiner_noun_agreement_with_adj_irregular_1",
             "determiner_noun_agreement_with_adj_irregular_2"]

# source -> files: published name -> URL. Licences and why each use is allowed: bench/DATA.md.
SOURCES = {
    "cowsl2h": {"cowsl2h.tar.gz": f"https://codeload.github.com/ucdaviscl/cowsl2h/tar.gz/{COWS}"},
    "blimp": {f"{u}.jsonl": f"https://raw.githubusercontent.com/alexwarstadt/blimp/{BLIMP}/data/{u}.jsonl"
              for u in BLIMP_SVA + BLIMP_DET},
    "multiblimp": {"spa.tsv": f"https://huggingface.co/datasets/jumelet/multiblimp/resolve/{MULTIBLIMP}/spa/data.tsv"},
}


def sha256(path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def fetch(name: str) -> dict[str, str]:
    """Paths of one source's files, downloading what's missing and checking every checksum."""
    known = json.loads(SOURCES_JSON.read_text()) if SOURCES_JSON.exists() else {}
    record = known.setdefault(name, {})
    folder = RAW / name
    folder.mkdir(parents=True, exist_ok=True)
    out = {}
    for fname, url in SOURCES[name].items():
        dest = folder / fname
        if not dest.exists():
            print(f"  fetching {url}", flush=True)
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=120) as r, open(dest.with_suffix(".part"), "wb") as f:
                while chunk := r.read(1 << 20):
                    f.write(chunk)
            dest.with_suffix(".part").rename(dest)
        got = sha256(dest)
        want = record.get(fname, {}).get("sha256")
        if want and want != got:
            raise SystemExit(f"{dest} has sha256 {got}, recorded {want}: delete it to fetch again, or find out why")
        record[fname] = {"url": url, "sha256": got, "bytes": dest.stat().st_size}
        out[fname] = str(dest)
    SOURCES_JSON.parent.mkdir(parents=True, exist_ok=True)
    SOURCES_JSON.write_text(json.dumps(known, indent=1, sort_keys=True) + "\n")
    return out


if __name__ == "__main__":
    for n in sys.argv[1:] or SOURCES:
        fetch(n)
