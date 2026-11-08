"""The report: ``bench/RESULTS.md`` (tables) and ``bench/report/index.html`` (tables and charts).

Built from the latest scores, the history and the audit verdicts. Every number comes
with its 95% interval and the count it rests on; a number resting on fewer than
``MIN_N`` references or flags is shown as ``n<30`` instead.
"""

import math

from .metrics import MIN_N, RATIOS
from .paths import REPO

OUT_MD = REPO / "bench" / "RESULTS.md"
OUT_HTML = REPO / "bench" / "report" / "index.html"
LANGS = {"en": "English", "es": "Spanish"}
# What each kind of set is good for (sets.json "role"):
ROLE_METRICS = {
    # real corrections, sampled as they come: every metric
    "headline": ["P", "R", "R_target", "F05", "CP", "FA", "flipback"],
    # real corrections picked for their families: recall per family, and the clean side
    "families": ["R_grammar", "R_target", "FA", "flipback"],
    # generated pairs: scored by pair (see sets/minimal.py), never in the headline
    "diagnostic": ["pair", "sent_flagged", "clean_flagged", "FA"],
}
NAMES = {
    "P": "Precision (strict)", "P_any": "Precision (any reference)", "R": "Recall", "R_grammar": "Recall, grammar",
    "R_target": "Recall, targeted", "F05": "F0.5", "CP": "Correct fix", "CR": "Fix recall",
    "FA": "False alarms /1k", "clean_flagged": "Clean flagged", "flipback": "Undoes fix", "sent_flagged": "Wrong sentence flagged",
    "pair": "Pair right",
}
EXPLAIN = {k: v[3] for k, v in RATIOS.items()} | {
    "F05": "F0.5 of strict precision and recall (precision weighs four times as much)",
}


def fmt(m: dict | None, metric: str, ci: bool = True) -> str:
    """'62.1 (55.0–68.9)', with percentages for shares and plain numbers for rates."""
    if not m or m.get("value") is None or (isinstance(m["value"], float) and math.isnan(m["value"])):
        return "–"
    if not m.get("enough", m["n"] >= MIN_N):
        return f"n<{MIN_N}"
    scale = 1 if metric == "FA" else 100
    v, lo, hi = (m[k] * scale for k in ("value", "lo", "hi"))
    return f"{v:.1f} ({lo:.1f}–{hi:.1f})" if ci else f"{v:.1f}"


def columns(st: dict) -> list[str]:
    """The set's metrics, with precision against any reference when some items have a second corrector."""
    cols = ROLE_METRICS[st.get("role", "headline")]
    return [cols[0], "P_any", *cols[1:]] if st.get("second_refs") and cols[0] == "P" else cols


def rows_for(results: dict, lang: str) -> tuple[list[dict], list[dict]]:
    systems = [s for s in results["systems"] if s["lang"] == lang]
    sets = [s for s in results["sets"] if s["lang"] == lang]
    return systems, sets


def label(s: dict) -> str:
    return s["id"] + (" ★" if s.get("ships") else "")


def families(results: dict, set_id: str, systems: list[dict], prefix: str = "R:") -> list[tuple[str, float]]:
    """Families with references in this set (or with ``PAIR:``, paradigms with pairs), most
    frequent first, with their counts."""
    counts: dict[str, float] = {}
    for s in systems:
        for name, m in results["scores"].get(s["id"], {}).get(set_id, {}).get("locked", {}).items():
            if name.startswith(prefix):
                key = name[len(prefix):]
                counts[key] = max(counts.get(key, 0), m["n"])
    return sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))


def breakdown(st: dict) -> tuple[str, str, str]:
    """What a set's second table breaks down by: (metric prefix, its column name, caption)."""
    if st.get("role") == "diagnostic":
        return "PAIR:", "Paradigm", "Pairs right by paradigm"
    return "R:", "Family", "Recall by family of the reference edits"


def seen(st: dict) -> str:
    """How many items the build left out because training data holds them."""
    n = st.get("seen_in_training")
    if n is None:
        return ""
    return f"{n} more left out as seen in training data. " if n else "None left out as seen in training data. "


def agreement(st: dict) -> str:
    a = st.get("agreement")
    if not a or a.get("precision") is None:
        return ""
    return (f"Two instructors corrected {a['items']} of the locked sentences independently. Scored like a checker against "
            f"the first, the second scores {100 * a['precision']:.1f}% strict precision and {100 * a['recall']:.1f}% "
            "recall: the ceiling a careful human reaches here.")


def estimated_precision(results: dict, verdicts: dict, sid: str, set_id: str) -> str:
    """Strict precision plus the share of unconfirmed flags a person judged right."""
    c = verdicts.get("counts", {}).get(sid, {}).get(set_id, {})
    judged = c.get("error", 0) + c.get("fine", 0)
    m = results["scores"].get(sid, {}).get(set_id, {}).get("locked", {}).get("P_any")
    if not m or judged < MIN_N:
        return f"{judged} judged"
    q = c.get("error", 0) / judged
    z, n = 1.96, judged  # Wilson interval for the judged share
    centre = (q + z * z / (2 * n)) / (1 + z * z / n)
    half = z * math.sqrt(q * (1 - q) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    p = m["value"]
    est = [100 * (p + (1 - p) * x) for x in (q, centre - half, centre + half)]
    return f"{est[0]:.1f} ({est[1]:.1f}–{est[2]:.1f}), {judged} judged"


CLEAN_ABOUT = (
    "What decides whether a version ships: flags on sentences people wrote, as their editor or instructor left "
    "them (the corrected side of every item in the human-made sets: {sets}). Generated pairs are left out. Per set, "
    "false alarms per 1,000 sentences and the share of sentences with any flag, each with its 95% interval; n is the "
    "sentences. Editors and instructors don't fix everything, so a few of these flags may be right, alike for "
    "every version."
)


def clean_human(results: dict, lang: str) -> tuple[list[dict], list[dict], list[dict]]:
    """The systems, the human-made sets (every role but generated pairs), and each version's
    change in false alarms on them against the version that ships."""
    systems, sets = rows_for(results, lang)
    human = [st for st in sets if st.get("role", "headline") != "diagnostic"]
    ids, ships = {st["id"] for st in human}, {s["id"] for s in systems if s.get("ships")}
    comps = [c for c in results["comparisons"].get(lang, [])
             if c["metric"] == "FA" and c["set"] in ids and ships & {c["a"], c["b"]}]
    return systems, human, comps


def clean_cells(results: dict, sid: str, st: dict) -> list[tuple[dict | None, str]]:
    sc = results["scores"].get(sid, {}).get(st["id"], {}).get("locked", {})
    return [(sc.get("FA"), "FA"), (sc.get("clean_flagged"), "clean_flagged")]


def clean_support(results: dict, systems: list[dict], st: dict) -> int:
    """Clean sentences behind a set's false alarms (the same for every system)."""
    return max((int(m["n"]) for s in systems if (m := clean_cells(results, s["id"], st)[0][0])), default=0)


def clean_section(results: dict, lang: str) -> list[str]:
    systems, human, comps = clean_human(results, lang)
    if not human:
        return []
    head = [h for st in human for h in (f"{st['id']} /1k (n={clean_support(results, systems, st)})", f"{st['id']} flagged")]
    out = ["", "### False alarms on clean human text", "",
           CLEAN_ABOUT.format(sets=", ".join(st["id"] for st in human)), "",
           "| System | " + " | ".join(head) + " |", "|---|" + "---|" * len(head)]
    for s in systems:
        out.append(f"| {label(s)} | " + " | ".join(fmt(m, k) for st in human for m, k in clean_cells(results, s["id"], st))
                   + " |")
    if comps:
        out += ["", "Change in false alarms per 1,000 against what ships, judged as in the version comparisons:", ""]
        out += _comparison_rows(comps)
    return out


def markdown(results: dict, verdicts: dict) -> str:
    out = [
        "# Grammar benchmark results",
        "",
        f"Benchmark version {results['version']} · scoring `{results['scoring'][:12]}` · shipping code "
        f"`{results['code'][:12]}` · commit `{results['commit'][:12]}`. Generated by `pnpm bench`; don't edit.",
        "",
        "Locked split only (the headline). Each cell: value (95% interval). Shares are percentages; false alarms "
        f"are per 1,000 corrected sentences. `n<{MIN_N}`: too few references or flags to say. ★ ships today. "
        "See bench/README.md for how each number is computed and what it can't tell you.",
    ]
    if results.get("tripwire", {}).get("sentences seen"):
        out += ["", f"> **Warning:** {results['tripwire']['sentences seen']} benchmark sentences now appear in "
                "training data. Rebuild the sets before trusting these numbers."]
    for lang, lname in LANGS.items():
        systems, sets = rows_for(results, lang)
        if not systems or not sets:
            continue
        out += ["", f"## {lname}"] + clean_section(results, lang)
        for st in sets:
            role = st.get("role", "headline")
            cols = columns(st)
            out += ["", f"### {st['id']} ({st['domain']}, {role})", "",
                    f"{st.get('locked', st['items'])} locked of {st['items']} items, from {st.get('locked_groups', '?')} "
                    f"of {st.get('groups', '?')} {'articles' if st['domain'] == 'wikipedia' else 'groups'}. "
                    f"{seen(st)}{st.get('about', '')}".rstrip(), "",
                    "| System | " + " | ".join(NAMES[c] for c in cols) + " |",
                    "|---|" + "---|" * len(cols)]
            for s in systems:
                sc = results["scores"].get(s["id"], {}).get(st["id"], {}).get("locked")
                if sc is None:
                    continue
                out.append(f"| {label(s)} | " + " | ".join(fmt(sc.get(c), c) for c in cols) + " |")
            prefix, column, caption = breakdown(st)
            fams = [(f, n) for f, n in families(results, st["id"], systems, prefix) if n >= MIN_N]
            if fams:
                out += ["", f"{caption}:", "",
                        f"| {column} | n | " + " | ".join(label(s) for s in systems) + " |",
                        "|---|---|" + "---|" * len(systems)]
                for f, n in fams:
                    cells = [fmt(results["scores"].get(s["id"], {}).get(st["id"], {}).get("locked", {}).get(f"{prefix}{f}"),
                                 "R") for s in systems]
                    out.append(f"| {f} | {int(n)} | " + " | ".join(cells) + " |")
            if agreement(st):
                out += ["", agreement(st)]
            if role == "headline":
                out += ["", "Estimated precision with hand-audited flags: " + "; ".join(
                    f"{s['id']} {estimated_precision(results, verdicts, s['id'], st['id'])}" for s in systems) + "."]
        out += comparisons(results["comparisons"].get(lang, []))
    out += ["", "## Metrics", ""] + [f"- **{NAMES.get(k, k)}** (`{k}`): {v}." for k, v in EXPLAIN.items()]
    return "\n".join(out) + "\n"


def _comparison_rows(comps: list[dict]) -> list[str]:
    out = ["| From | To | Set | Metric | Change (95% interval) | Holm p | Verdict |", "|---|---|---|---|---|---|---|"]
    for c in sorted(comps, key=lambda c: (not c["real"], c["set"], c["a"], c["b"], c["metric"])):
        scale = 1 if c["metric"] == "FA" else 100
        out.append(f"| {c['a']} | {c['b']} | {c['set']} | {c['metric']} | {c['diff'] * scale:+.1f} "
                   f"({c['lo'] * scale:+.1f} to {c['hi'] * scale:+.1f}) | {c['p_holm']:.3f} | "
                   f"{'real' if c['real'] else 'noise'} |")
    return out


def comparisons(comps: list[dict]) -> list[str]:
    """Every comparison of a set's main metrics, and the breakdowns (by family or paradigm) that are real."""
    if not comps:
        return []
    head = [c for c in comps if c.get("tier", "headline") == "headline"]
    rest = [c for c in comps if c.get("tier", "headline") != "headline"]
    real_rest = [c for c in rest if c["real"]]
    out = ["", "Version comparisons use a paired bootstrap on the same resamples. A difference is real when its 95% "
           "interval excludes zero and its Holm-adjusted p (over every comparison of its tier in this language) is "
           "under 0.05."]
    if head:
        out += ["", f"### Version comparisons: main metrics ({sum(c['real'] for c in head)} real of {len(head)})",
                ""] + _comparison_rows(head)
    if rest:
        out += ["", f"### Version comparisons: by family or paradigm ({len(real_rest)} real of {len(rest)})", "",
                "Only the real ones are listed; report/index.html lists all."]
        if real_rest:
            out += [""] + _comparison_rows(real_rest)
    return out


def write(results: dict, history: list[dict], verdicts: dict) -> None:
    from . import report_html  # imports this module's helpers

    OUT_MD.write_text(markdown(results, verdicts))
    OUT_HTML.parent.mkdir(parents=True, exist_ok=True)
    OUT_HTML.write_text(report_html.page(results, history, verdicts))
