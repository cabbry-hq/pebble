"""Score every run the runner listed, then update the history, the audit sheet and the report.

  uv run --no-sync python -I -m pebble_bench.score ~/.cache/pebble-bench/v1/runs.json

``bench/run/cli.ts`` calls this after its checkers finish. Per system and set it scores
the locked split (the headline) and the open split (for looking at examples), compares
versions on the same bootstrap resamples, appends new results to ``bench/history.jsonl``
and writes the report.
"""

import hashlib
import json
import subprocess
import sys
from collections import Counter
from pathlib import Path

from . import audit, classify, contamination, history, metrics, report
from .items import window
from .match import item_counts
from .paths import BENCH_VERSION, CACHE, REPO, WORK

DATA = REPO / "bench" / "data"
# Metrics compared between two versions (which versions: ``pairs``), by the set's role,
# plus recall per family (or, on generated pairs, pairs right per paradigm):
COMPARED = {"headline": ["P", "R", "F05", "CP", "FA", "R_target"], "families": ["R_grammar", "R_target", "FA"],
            "diagnostic": ["pair", "sent_flagged", "clean_flagged"]}


# Modules that fetch, build or report: what they do to a score is already in the sets'
# checksums, or they don't touch scores at all. Every other module counts, new ones too.
NOT_SCORING = {"__init__.py", "audit.py", "build.py", "contamination.py", "exclude.py", "fetch.py", "history.py",
               "paths.py", "report.py", "report_html.py"}


def scoring_checksum() -> str:
    """Everything that decides a score besides the run: the scoring code, the taxonomy and
    which sets there are (id, language, role, checksum; not their descriptions)."""
    here = Path(__file__).parent
    files = sorted(f for f in here.glob("*.py") if f.name not in NOT_SCORING) + [here / "taxonomy.json"]
    parts = [f"{f.name}:{hashlib.sha256(f.read_bytes()).hexdigest()}" for f in files]
    sets = json.loads((DATA / "sets.json").read_text())["sets"]
    parts += [f"set:{s['id']}:{s['lang']}:{s.get('role', 'headline')}:{s['sha256']}" for s in sets]
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()


# What a run writes itself: leaving it uncommitted doesn't change the code that scores.
OUTPUTS = ["bench/RESULTS.md", "bench/report", "bench/history.jsonl", "bench/data/audit.json"]


def git_commit() -> str:
    try:
        head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=REPO, capture_output=True, text=True).stdout.strip()
        dirty = subprocess.run(["git", "status", "--porcelain", "--", "bench", "../../packages/app/src/lib/marks",
                                *(f":(exclude){p}" for p in OUTPUTS)], cwd=REPO,
                               capture_output=True, text=True).stdout.strip()
        return head + ("+dirty" if dirty else "")
    except OSError:
        return "unknown"


def targets(system: dict, systems: dict[str, dict]) -> set[str] | None:
    """The families a model claims (its labels' thresholds); a merged system claims its
    model's; None for broad checkers.

    A model's ``ACC`` is a verb's accent (``src/lib/marks/model/types.ts``: llego/llegó),
    which is the benchmark's ``ACC:VERB``; the benchmark's ``ACC`` (Japon/Japón) is
    outside what the model claims."""
    if system["kind"] == "merged":
        return targets(systems[system["parts"][1]], systems)
    if system["kind"] == "harper" or not system.get("folder"):
        return None
    labels = Path(system["folder"]) / "labels.json"
    if not labels.exists():
        return None
    fams = set(json.loads(labels.read_text()).get("thresholds", {}))
    return {"ACC:VERB" if f == "ACC" else f for f in fams} or None


class FlagFamilies:
    """ERRANT family of a flag's suggestion, cached across runs (spaCy is the slow part)."""

    def __init__(self):
        self.path = WORK / "flag-families.json"
        self.cache: dict[str, str] = json.loads(self.path.read_text()) if self.path.exists() else {}
        self.added = 0

    def __call__(self, sentence: str, start: int, end: int, fix: str, lang: str) -> str:
        key = hashlib.sha1(f"{lang}\x1f{sentence}\x1f{start}\x1f{end}\x1f{fix}".encode()).hexdigest()
        if key not in self.cache:
            self.cache[key] = classify.flag_type(sentence, start, end, fix, lang)[1]
            self.added += 1
        return self.cache[key]

    def save(self):
        if self.added:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            self.path.write_text(json.dumps(self.cache))


def read_jsonl(path: Path) -> list[dict]:
    return [json.loads(line) for line in path.open() if line.strip()]


def score_run(system: dict, set_info: dict, items: list[dict], outputs: dict, families,
              tgt: set[str] | None) -> tuple[dict, list]:
    """Counts per split and group, and the unconfirmed flags of a headline set's locked split."""
    grammar = set(classify._taxonomy()[set_info["lang"]]["grammar_families"])
    per: dict[str, dict[str, Counter]] = {"locked": {}, "open": {}}
    unconfirmed = []
    for it in items:
        out = outputs.get(it["id"])
        if out is None:
            raise ValueError(f"{system['id']} on {set_info['id']}: no output for {it['id']}")
        c, unc = item_counts(it, out, set_info["lang"], grammar, tgt, families)
        per[it["split"]].setdefault(it["group"], Counter()).update(c)
        if it["split"] == "locked" and set_info.get("role", "headline") == "headline":  # where precision is shown
            unconfirmed += [{**u, "item": it["id"], "system": system["id"], "set": set_info["id"]} for u in unc]
    return per, unconfirmed


def pairs(systems: list[dict], lang: str) -> list[tuple[str, str]]:
    """The comparisons for one language, older version first: consecutive versions of each
    kind (models, modules, and models merged with Harper, which is what ships); every
    version against the one that ships; every merged system against Harper alone."""
    mine = [s for s in systems if s["lang"] == lang]
    order = {s["id"]: i for i, s in enumerate(mine)}
    out = []
    for kind in ("model", "module", "merged"):
        line = [s for s in mine if s["kind"] == kind]
        out += [(a["id"], b["id"]) for a, b in zip(line, line[1:])]
    ships = {k: next((s["id"] for s in mine if s["kind"] == k and s.get("ships")), None) for k in ("model", "merged")}
    for s in mine:
        ref = ships["merged" if s["kind"] == "merged" else "model"] if s["kind"] != "harper" else None
        if ref and ref != s["id"]:
            out.append(tuple(sorted((ref, s["id"]), key=order.__getitem__)))
    out += [(s["parts"][0], s["id"]) for s in mine if s["kind"] == "merged"]
    return list(dict.fromkeys(out))


def main(runs_file: str) -> None:
    runs = json.loads(Path(runs_file).read_text())
    manifest = json.loads((DATA / "sets.json").read_text())
    if str(manifest["version"]) != BENCH_VERSION or str(runs["version"]) != BENCH_VERSION:
        raise SystemExit(f"benchmark version mismatch: code {BENCH_VERSION}, sets {manifest['version']}, runs {runs['version']}")
    set_info = {s["id"]: s for s in manifest["sets"]}
    systems = {s["id"]: s for s in runs["systems"]}
    families = FlagFamilies()
    items_of: dict[str, list[dict]] = {}
    tables: dict[tuple[str, str, str], metrics.Table] = {}
    unconfirmed: list[dict] = []
    for run in runs["runs"]:
        sid, set_id = run["system"]["id"], run["set"]["id"]
        info = set_info[set_id]
        if run["set"]["sha256"] != info["sha256"]:
            raise SystemExit(f"{sid} ran on another build of {set_id}: run it again (pnpm bench)")
        if set_id not in items_of:
            raw = (CACHE / info["file"]).read_bytes()
            if hashlib.sha256(raw).hexdigest() != info["sha256"]:
                raise SystemExit(f"{set_id} changed on disk since sets.json was written: rebuild it (pnpm bench:data)")
            items_of[set_id] = [json.loads(line) for line in raw.decode().splitlines() if line.strip()]
        outputs = {o["id"]: o for o in read_jsonl(Path(run["output"]))}
        per, unc = score_run(systems[sid], info, items_of[set_id], outputs, families, targets(systems[sid], systems))
        for split, groups in per.items():
            tables[(sid, set_id, split)] = metrics.Table(groups)
        unconfirmed += unc
        print(f"  scored {sid} on {set_id}", flush=True)
    families.save()

    # Metrics with intervals; every system on a set shares that set's resamples.
    results: dict = {"version": int(BENCH_VERSION), "scoring": scoring_checksum(), "code": runs["code"],
                     "commit": git_commit(), "systems": list(systems.values()), "sets": manifest["sets"],
                     "scores": {}, "comparisons": {}}
    weights = {}
    for (sid, set_id, split), t in tables.items():
        key = (set_id, split)
        if key not in weights:
            weights[key] = metrics.resamples(t.groups, f"{set_id}:{split}:{set_info[set_id]['sha256']}")
        results["scores"].setdefault(sid, {}).setdefault(set_id, {})[split] = metrics.summarise(t, weights[key])

    for lang in ("en", "es"):
        comps = []
        for a, b in pairs(list(systems.values()), lang):
            # Targeted recall is compared only between versions that claim the same families:
            # otherwise the change would be in what is counted, not in the checker.
            same_targets = targets(systems[a], systems) == targets(systems[b], systems)
            for set_id, info in set_info.items():
                ta, tb = tables.get((a, set_id, "locked")), tables.get((b, set_id, "locked"))
                if info["lang"] != lang or ta is None or tb is None:
                    continue
                w = weights[(set_id, "locked")]
                role = info.get("role", "headline")
                if role == "diagnostic":
                    fams = [f"PAIR:{x}" for x in sorted({k[6:] for k in ta.keys + tb.keys if k.startswith("items:")})]
                else:
                    fams = [f"R:{f}" for f in sorted({k[5:] for k in ta.keys + tb.keys if k.startswith("refs:")})]
                for name in COMPARED[role] + fams:
                    if name == "R_target" and not same_targets:
                        continue
                    got = metrics.compare(ta, tb, w, name)
                    if got:
                        tier = "headline" if name in COMPARED[role] else "breakdown"
                        comps.append({"a": a, "b": b, "set": set_id, "metric": name, "tier": tier, **got})
        metrics.holm(comps)
        results["comparisons"][lang] = comps

    sentences = {window(s) for items in items_of.values() for it in items for s in it["sides"].values()}
    results["tripwire"] = contamination.tripwire(sentences)
    if results["tripwire"]["sentences seen"]:
        print(f"WARNING: {results['tripwire']['sentences seen']} benchmark sentences are now in training data. "
              "Rebuild the sets (bump BENCH_VERSION) before trusting new results.", file=sys.stderr)

    out_dir = CACHE / f"v{BENCH_VERSION}" / "results"
    out_dir.mkdir(parents=True, exist_ok=True)
    (out_dir / "latest.json").write_text(json.dumps(results, indent=1))
    added = history.append(results)
    verdicts = audit.update(unconfirmed)
    report.write(results, history.load(), verdicts)
    print(f"history: {added} new entries; report: bench/report/index.html, bench/RESULTS.md")


if __name__ == "__main__":
    main(sys.argv[1])
