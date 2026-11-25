"""The HTML report: the tables of RESULTS.md, plus each metric charted across versions.

One self-contained file (inline CSS, SVG and a few lines of script for tooltips), light
and dark. Chart colours are the dataviz reference palette's first two slots, validated
for both modes; every value a chart shows is also in a table.
"""

import html
import json
import math

from .metrics import MIN_N
from .report import (CLEAN_ABOUT, EXPLAIN, LANGS, NAMES, ROLE_METRICS, agreement, breakdown, clean_cells, clean_human,
                     clean_support, columns, estimated_precision, families, fmt, label, rows_for, seen)

CHARTED = ["P", "R", "FA", "pair"]
CSS = """
:root{color-scheme:light;--page:#f9f9f7;--surface:#fcfcfb;--ink:#0b0b0b;--ink-2:#52514e;--muted:#898781;
--grid:#e1e0d9;--axis:#c3c2b7;--ring:rgba(11,11,11,.10);--s1:#2a78d6;--s2:#eb6834;--warn-bg:#fdf3dc;--good:#006300}
@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;--page:#0d0d0d;--surface:#1a1a19;
--ink:#f0efec;--ink-2:#c3c2b7;--grid:#2c2c2a;--axis:#383835;--ring:rgba(255,255,255,.10);--s1:#3987e5;--s2:#d95926;
--warn-bg:#3a2c0c;--good:#0ca30c}}
:root[data-theme="dark"]{color-scheme:dark;--page:#0d0d0d;--surface:#1a1a19;--ink:#f0efec;--ink-2:#c3c2b7;--grid:#2c2c2a;
--axis:#383835;--ring:rgba(255,255,255,.10);--s1:#3987e5;--s2:#d95926;--warn-bg:#3a2c0c;--good:#0ca30c}
*{box-sizing:border-box}
body{margin:0;background:var(--page);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1080px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:28px;margin:0 0 4px}h2{font-size:22px;margin:40px 0 8px}h3{font-size:17px;margin:28px 0 6px}
p{margin:6px 0;max-width:72ch}.meta,.note{color:var(--ink-2);font-size:13px}
nav{display:flex;gap:16px;flex-wrap:wrap;margin:16px 0;font-size:14px}a{color:var(--s1)}
.card{background:var(--surface);border:1px solid var(--ring);border-radius:12px;padding:16px;margin:12px 0}
.scroll{overflow-x:auto}
table{border-collapse:collapse;font-size:13px;font-variant-numeric:tabular-nums;width:100%}
th,td{padding:6px 10px;border-bottom:1px solid var(--grid);text-align:right;white-space:nowrap}
th:first-child,td:first-child{text-align:left}th{color:var(--ink-2);font-weight:600}
td small{color:var(--muted)}.real{color:var(--good);font-weight:600}.noise{color:var(--muted)}
details{margin:8px 0}summary{cursor:pointer;color:var(--ink-2);font-size:13px}
.warn{background:var(--warn-bg);border-radius:8px;padding:10px 14px;margin:12px 0}
.panels{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px}
.panel h4{margin:0 0 4px;font-size:13px;color:var(--ink-2);font-weight:600}
.legend{display:flex;gap:16px;flex-wrap:wrap;font-size:13px;color:var(--ink-2);margin:4px 0 8px}
.legend span{display:inline-flex;align-items:center;gap:6px}
.key{display:inline-block;width:16px;height:2px;border-radius:1px}
svg text{fill:var(--muted);font-size:11px}
.hit{fill:transparent;cursor:default}.hit:focus{outline:none;stroke:var(--ink-2);stroke-width:1}
#tip{position:fixed;pointer-events:none;background:var(--surface);color:var(--ink);border:1px solid var(--ring);
border-radius:8px;padding:6px 10px;font-size:12px;box-shadow:0 4px 16px rgba(0,0,0,.12);max-width:300px}
#tip b{display:block;font-size:14px}
"""
SCRIPT = """
const tip=document.getElementById('tip');
function show(e){const t=e.target.closest('[data-tip]');if(!t)return;const [v,rest]=t.dataset.tip.split('|');
tip.replaceChildren();const b=document.createElement('b');b.textContent=v;tip.append(b,document.createTextNode(rest));
tip.hidden=false;const r=t.getBoundingClientRect();tip.style.left=Math.min(innerWidth-310,r.left+r.width/2+8)+'px';
tip.style.top=(r.top-8-tip.offsetHeight)+'px';}
function hide(){tip.hidden=true;}
document.addEventListener('pointerover',show);document.addEventListener('focusin',show);
document.addEventListener('pointerout',hide);document.addEventListener('focusout',hide);
"""


def esc(s) -> str:
    return html.escape(str(s))


def cell(m: dict | None, metric: str) -> str:
    text = fmt(m, metric)
    if "(" not in text:
        return f"<td>{esc(text)}</td>"
    v, ci = text.split(" ", 1)
    return f"<td>{esc(v)} <small>{esc(ci)}</small></td>"


def set_tables(results: dict, verdicts: dict, systems: list[dict], st: dict) -> str:
    role = st.get("role", "headline")
    cols = columns(st)
    head = "".join(f"<th title='{esc(EXPLAIN.get(c, ''))}'>{esc(NAMES[c])}</th>" for c in cols)
    rows = []
    for s in systems:
        sc = results["scores"].get(s["id"], {}).get(st["id"], {}).get("locked")
        if sc is not None:
            rows.append(f"<tr><td>{esc(label(s))}</td>" + "".join(cell(sc.get(c), c) for c in cols) + "</tr>")
    out = [f"<h3>{esc(st['id'])}</h3>",
           f"<p class=note>{esc(st['domain'])} · {esc(role)} · {st.get('locked', st['items'])} locked of {st['items']} "
           f"items, from {st.get('locked_groups', '?')} of {st.get('groups', '?')} groups. {esc(seen(st))}"
           f"{esc(st.get('about', ''))}</p>",
           f"<div class='card scroll'><table><thead><tr><th>System</th>{head}</tr></thead><tbody>{''.join(rows)}"
           "</tbody></table></div>"]
    prefix, column, caption = breakdown(st)
    fams = [(f, n) for f, n in families(results, st["id"], systems, prefix) if n >= MIN_N]
    if fams:
        hdr = "".join(f"<th>{esc(label(s))}</th>" for s in systems)
        body = []
        for f, n in fams:
            cells = "".join(cell(results["scores"].get(s["id"], {}).get(st["id"], {}).get("locked", {}).get(f"{prefix}{f}"),
                                 "R") for s in systems)
            body.append(f"<tr><td>{esc(f)}</td><td>{int(n)}</td>{cells}</tr>")
        out.append(f"<p class=note>{esc(caption)}</p><div class='card scroll'><table><thead>"
                   f"<tr><th>{esc(column)}</th><th>n</th>{hdr}</tr></thead><tbody>{''.join(body)}</tbody></table></div>")
    if agreement(st):
        out.append(f"<p class=note>{esc(agreement(st))}</p>")
    if role == "headline":
        est = "; ".join(f"{s['id']} {estimated_precision(results, verdicts, s['id'], st['id'])}" for s in systems)
        out.append(f"<p class=note>Precision once hand-audited flags are counted: {esc(est)}.</p>")
    return "\n".join(out)


def _series(history: list[dict], results: dict, lang: str, st: dict) -> tuple[list[str], dict, dict]:
    """Versions in date order, and per series the latest entry for each version, measured
    under this run's benchmark version, shipping code and build of the set (never a mix)."""
    rows = [e for e in history if e["bench"] == results["version"] and e["code"] == results["code"][:16]
            and e["lang"] == lang and e["set"] == st["id"] and e["set_sha256"] == st["sha256"][:16]]
    latest: dict[str, dict] = {}
    for e in rows:  # history is in time order: later lines win
        latest[e["system"]] = e
    models = sorted((e for e in latest.values() if e["kind"] in ("model", "module")), key=lambda e: (e["system_date"], e["system"]))
    versions = [e["system"] for e in models]
    alone = {e["system"]: e for e in models}
    merged = {e["system"].split("+", 1)[1]: e for e in latest.values() if e["kind"] == "merged"}
    harper = next((e for e in latest.values() if e["kind"] == "harper"), None)
    return versions, {"Model alone": alone, "Harper + model": merged}, {"harper": harper}


def panel(metric: str, versions: list[str], series: dict, ref: dict | None) -> str:
    w, h, left, right, top, bottom = 320, 190, 40, 12, 10, 44
    pw, ph = w - left - right, h - top - bottom
    scale = 1 if metric == "FA" else 100
    vals = [v for s in series.values() for e in s.values() for v in e["metrics"].get(metric, [None, None, None])[:3] if v is not None]
    if ref and ref["metrics"].get(metric):
        vals += [v for v in ref["metrics"][metric][:3] if v is not None]
    if not vals or not versions:
        return ""
    top_v = 100.0 if metric != "FA" else max(10.0, math.ceil(max(vals) * scale / 10) * 10)
    y = lambda v: top + ph - (v * scale / top_v) * ph  # noqa: E731
    step = pw / max(1, len(versions))
    x = lambda i: left + step * (i + 0.5)  # noqa: E731
    parts = [f"<svg viewBox='0 0 {w} {h}' width='100%' role='img' aria-label='{esc(NAMES[metric])} by version'>"]
    for k in range(5):
        tv = top_v * k / 4
        yy = top + ph - ph * k / 4
        parts.append(f"<line x1='{left}' x2='{w - right}' y1='{yy:.1f}' y2='{yy:.1f}' stroke='var(--grid)' stroke-width='1'/>"
                     f"<text x='{left - 6}' y='{yy + 4:.1f}' text-anchor='end'>{tv:.0f}</text>")
    for i, v in enumerate(versions):
        parts.append(f"<text x='{x(i):.1f}' y='{h - bottom + 16}' text-anchor='middle'>{esc(v.removeprefix('en-').removeprefix('es-'))}</text>")
    if ref and ref["metrics"].get(metric) and ref["metrics"][metric][0] is not None:
        rv = ref["metrics"][metric]
        parts.append(f"<line x1='{left}' x2='{w - right}' y1='{y(rv[0]):.1f}' y2='{y(rv[0]):.1f}' stroke='var(--ink-2)' "
                     f"stroke-width='1'/><text x='{w - right}' y='{y(rv[0]) - 4:.1f}' text-anchor='end'>Harper alone</text>")
    for n, (name, entries) in enumerate(series.items()):
        colour = f"var(--s{n + 1})"
        dx = (n - (len(series) - 1) / 2) * 8
        pts = [(i, entries[v]["metrics"].get(metric)) for i, v in enumerate(versions) if v in entries]
        pts = [(i, m) for i, m in pts if m and m[0] is not None and m[3] >= MIN_N]
        if len(pts) > 1:
            path = " ".join(f"{'M' if k == 0 else 'L'}{x(i) + dx:.1f},{y(m[0]):.1f}" for k, (i, m) in enumerate(pts))
            parts.append(f"<path d='{path}' fill='none' stroke='{colour}' stroke-width='2' stroke-linejoin='round' opacity='.5'/>")
        for i, m in pts:
            cx = x(i) + dx
            tip = (f"{m[0] * scale:.1f} ({m[1] * scale:.1f}–{m[2] * scale:.1f})|{versions[i]} · {name} · "
                   f"{NAMES[metric]}, n={int(m[3])}")
            parts.append(f"<line x1='{cx:.1f}' x2='{cx:.1f}' y1='{y(m[1]):.1f}' y2='{y(m[2]):.1f}' stroke='{colour}' "
                         f"stroke-width='2' stroke-linecap='round'/><circle cx='{cx:.1f}' cy='{y(m[0]):.1f}' r='4' "
                         f"fill='{colour}' stroke='var(--surface)' stroke-width='2'/><circle class='hit' cx='{cx:.1f}' "
                         f"cy='{y(m[0]):.1f}' r='12' tabindex='0' data-tip='{esc(tip)}'/>")
    parts.append("</svg>")
    return f"<div class='card panel'><h4>{esc(NAMES[metric])}{' (%)' if metric != 'FA' else ''}</h4>{''.join(parts)}</div>"


def charts(history: list[dict], results: dict, lang: str, st: dict) -> str:
    versions, series, ref = _series(history, results, lang, st)
    version = results["version"]
    series = {k: v for k, v in series.items() if v}
    if not versions:
        return ""
    keys = "".join(f"<span><i class=key style='background:var(--s{n + 1})'></i>{esc(k)}</span>" for n, k in enumerate(series))
    if ref["harper"]:
        keys += "<span><i class=key style='background:var(--ink-2);height:1px'></i>Harper alone</span>"
    panels = "".join(panel(m, versions, series, ref["harper"]) for m in CHARTED if m in ROLE_METRICS[st.get("role", "headline")])
    return (f"<p class=note>{esc(st['id'])}: each version's value with its 95% interval (benchmark version {version}).</p>"
            f"<div class=legend>{keys}</div><div class=panels>{panels}</div>")


def comparison_table(comps: list[dict]) -> str:
    rows = []
    for c in sorted(comps, key=lambda c: (not c["real"], c["set"], c["a"], c["b"], c["metric"])):
        s = 1 if c["metric"] == "FA" else 100
        verdict = "<span class=real>real</span>" if c["real"] else "<span class=noise>noise</span>"
        rows.append(f"<tr><td>{esc(c['a'])} → {esc(c['b'])}</td><td>{esc(c['set'])}</td><td>{esc(c['metric'])}</td>"
                    f"<td>{c['diff'] * s:+.1f} <small>({c['lo'] * s:+.1f} to {c['hi'] * s:+.1f})</small></td>"
                    f"<td>{c['p_holm']:.3f}</td><td>{verdict}</td></tr>")
    return ("<div class='card scroll'><table><thead><tr><th>Change</th><th>Set</th><th>Metric</th><th>Difference</th>"
            f"<th>Holm p</th><th>Verdict</th></tr></thead><tbody>{''.join(rows)}</tbody></table></div>")


def clean_table(results: dict, lang: str) -> str:
    """The false alarms on clean human text, first in each language: what decides shipping."""
    systems, human, comps = clean_human(results, lang)
    if not human:
        return ""
    head = "".join(f"<th>{esc(st['id'])} /1k <small>n={clean_support(results, systems, st)}</small></th>"
                   f"<th>{esc(st['id'])} flagged</th>" for st in human)
    rows = "".join(f"<tr><td>{esc(label(s))}</td>" + "".join(cell(m, k) for st in human
                                                             for m, k in clean_cells(results, s["id"], st)) + "</tr>"
                   for s in systems)
    out = ["<h3>False alarms on clean human text</h3>",
           f"<p class=note>{esc(CLEAN_ABOUT.format(sets=', '.join(st['id'] for st in human)))}</p>",
           f"<div class='card scroll'><table><thead><tr><th>System</th>{head}</tr></thead><tbody>{rows}</tbody>"
           "</table></div>"]
    if comps:
        out.append("<p class=note>Change in false alarms per 1,000 against what ships, judged as in the version "
                   f"comparisons:</p>{comparison_table(comps)}")
    return "".join(out)


def comparisons(comps: list[dict]) -> str:
    """Every comparison of a set's main metrics; the real breakdowns, with the noise folded away."""
    if not comps:
        return ""
    head = [c for c in comps if c.get("tier", "headline") == "headline"]
    rest = [c for c in comps if c.get("tier", "headline") != "headline"]
    real, noise = [c for c in rest if c["real"]], [c for c in rest if not c["real"]]
    out = ["<p class=note>Version comparisons use a paired bootstrap on the same resamples. A difference is real when "
           "its 95% interval excludes zero and its Holm-adjusted p (over every comparison of its tier in this "
           "language) is under 0.05.</p>"]
    if head:
        out.append(f"<h3>Version comparisons: main metrics</h3><p class=note>{sum(c['real'] for c in head)} of "
                   f"{len(head)} are real.</p>{comparison_table(head)}")
    if rest:
        out.append(f"<h3>Version comparisons: by family or paradigm</h3><p class=note>{len(real)} of {len(rest)} are "
                   "real.</p>" + (comparison_table(real) if real else ""))
    if noise:
        out.append(f"<details><summary>The other {len(noise)}, all noise</summary>{comparison_table(noise)}</details>")
    return "".join(out)


def page(results: dict, history: list[dict], verdicts: dict) -> str:
    body = ["<header><h1>Grammar benchmark</h1>",
            f"<p class=meta>Benchmark version {results['version']} · scoring {esc(results['scoring'][:12])} · shipping code "
            f"{esc(results['code'][:12])} · commit {esc(results['commit'][:12])}</p></header>",
            "<p>How well Pebble's grammar checkers find and fix real mistakes. Numbers come from the locked split "
            f"only, each with its 95% interval (resampling whole articles or essays); n&lt;{MIN_N} means too little "
            "evidence to say. ★ marks what ships today. bench/README.md explains every number and what the benchmark "
            "can't tell you.</p>"]
    if results.get("tripwire", {}).get("sentences seen"):
        body.append(f"<p class=warn>{results['tripwire']['sentences seen']} benchmark sentences now appear in training "
                    "data. Rebuild the sets before trusting these numbers.</p>")
    nav = [f"<a href='#{lang}'>{name}</a>" for lang, name in LANGS.items()] + ["<a href='#metrics'>Metrics</a>"]
    body.append(f"<nav>{''.join(nav)}</nav>")
    for lang, name in LANGS.items():
        systems, sets = rows_for(results, lang)
        if not systems or not sets:
            continue
        body.append(f"<section id={lang}><h2>{name}</h2>")
        body.append(clean_table(results, lang))
        for st in sets:
            body.append(set_tables(results, verdicts, systems, st))
            body.append(charts(history, results, lang, st))
        body.append(comparisons(results["comparisons"].get(lang, [])))
        body.append("</section>")
    body.append("<section id=metrics><h2>Metrics</h2><div class=card><table><tbody>" + "".join(
        f"<tr><td>{esc(NAMES.get(k, k))}</td><td style='text-align:left;white-space:normal'>{esc(v)}</td></tr>"
        for k, v in EXPLAIN.items()) + "</tbody></table></div>")
    body.append(f"<p class=note>Audit sheet: {verdicts.get('judged', 0)} flags judged, {verdicts.get('open', 0)} "
                "waiting (~/.cache/pebble-bench/v1/audit/sheet.tsv).</p></section>")
    data = esc(json.dumps({"version": results["version"], "commit": results["commit"]}))
    return ("<!doctype html><html lang=en><head><meta charset=utf-8><meta name=viewport content='width=device-width,"
            f"initial-scale=1'><title>Grammar Benchmark</title><style>{CSS}</style></head><body data-run='{data}'>"
            f"<main>{''.join(body)}</main><div id=tip role=tooltip hidden></div><script>{SCRIPT}</script></body></html>\n")
