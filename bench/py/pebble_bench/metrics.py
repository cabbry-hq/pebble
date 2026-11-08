"""Metrics from summed counts, with bootstrap confidence intervals and paired comparisons.

Sentences from one article (or essay) aren't independent, so the bootstrap resamples
groups, not sentences: B resamples of the groups with replacement, the metric computed on
each, and the 2.5th and 97.5th percentiles as the 95% interval.

Two systems are compared on the same resamples (a paired bootstrap). The p-value comes
from the bootstrap standard error of the difference, not from counting resamples, which
can't resolve p below 1/B and so could never survive a Holm correction over a few hundred
comparisons. With few groups behind a metric (G of them hold its denominator) the
bootstrap understates the error and a normal test calls too much real, so the SE is
widened by sqrt(G / (G - 1)) and the p-value read from Student's t with G - 1 degrees of
freedom, the usual small-sample correction for clustered data. A difference is real when
its 95% interval excludes zero and its Holm-adjusted p is under 0.05. Holm runs over every
comparison of one language, in two tiers corrected separately: each set's main metrics
(tier "headline"), and the breakdowns by family or paradigm.
"""

import hashlib
import math
from collections import Counter

import numpy as np

B = 2000
MIN_N = 30  # fewer references (for recall) or flags (for precision) than this: no number


def _ratio(num, den):
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where(den > 0, num / np.where(den > 0, den, 1), np.nan)


def _f05(p, r):
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.where((p + r) > 0, 1.25 * p * r / np.where(0.25 * p + r > 0, 0.25 * p + r, 1), 0.0)


# name -> (numerator, denominator, scale, what it says)
RATIOS = {
    "P": ("tp", "flags", 1, "strict precision: flags on an edit the editor made / all flags"),
    "P_any": ("tp_any", "flags", 1, "precision against any reference"),
    "R": ("det", "refs", 1, "recall: edits flagged / all edits"),
    "R_grammar": ("det_g", "refs_g", 1, "recall over grammar families"),
    "R_target": ("det_t", "refs_t", 1, "recall over the families this checker targets"),
    "CP": ("cor1", "flags", 1, "correction precision: flags whose first suggestion is the fix / all flags"),
    "CR": ("fixed", "refs", 1, "correction recall: edits a first suggestion fixes / all edits"),
    "FA": ("clean_flags", "clean", 1000, "flags per 1,000 corrected sentences"),
    "clean_flagged": ("clean_hit", "clean", 1, "share of corrected sentences with any flag"),
    "flipback": ("flipback", "clean", 1, "share of corrected sentences flagged on the corrected words"),
    "sent_flagged": ("err_hit", "items", 1, "share of erroneous sentences with any flag"),
    "pair": ("pair", "items", 1, "share of pairs whose wrong sentence has a flag and right sentence none"),
}
# Per-family metrics (``R:DET``) read the reference edits' family; per-label ones (``PAIR:x``)
# a generated pair's paradigm.
BY_LABEL = {"S": "hit", "PAIR": "pair"}


class Table:
    """Counts per group, for one system on one set."""

    def __init__(self, per_group: dict[str, Counter]):
        self.groups = sorted(per_group)
        self.keys = sorted({k for c in per_group.values() for k in c})
        self.col = {k: i for i, k in enumerate(self.keys)}
        self.m = np.array([[per_group[g][k] for k in self.keys] for g in self.groups], dtype=float)
        if not self.groups:
            self.m = np.zeros((0, len(self.keys)))

    def total(self, key: str) -> float:
        return float(self.m[:, self.col[key]].sum()) if key in self.col else 0.0

    def sums(self, weights: np.ndarray) -> dict[str, np.ndarray]:
        """Counts under each resample: weights is (B, groups) of how often each group is drawn."""
        s = weights @ self.m
        return {k: s[:, i] for k, i in self.col.items()}


def resamples(groups: list[str], seed: str) -> np.ndarray:
    rng = np.random.default_rng(int(hashlib.sha256(seed.encode()).hexdigest()[:16], 16))
    n = len(groups)
    idx = rng.integers(0, n, size=(B, n)) if n else np.zeros((B, 0), dtype=int)
    w = np.zeros((B, n))
    np.add.at(w, (np.arange(B)[:, None], idx), 1)
    return w


def values(s: dict[str, np.ndarray], name: str) -> np.ndarray:
    z = np.zeros_like(next(iter(s.values()))) if s else np.zeros(1)
    get = lambda k: s.get(k, z)  # noqa: E731
    if name == "F05":
        return _f05(_ratio(get("tp"), get("flags")), _ratio(get("det"), get("refs")))
    if name in RATIOS:
        num, den, scale, _ = RATIOS[name]
        return _ratio(get(num), get(den)) * scale
    fam_metric, fam = name.split(":", 1)
    if fam_metric == "R":
        return _ratio(get(f"det:{fam}"), get(f"refs:{fam}"))
    if fam_metric == "CR":
        return _ratio(get(f"fixed:{fam}"), get(f"refs:{fam}"))
    if fam_metric == "P":
        return _ratio(get(f"tp:{fam}"), get(f"flags:{fam}"))
    if fam_metric in BY_LABEL:
        return _ratio(get(f"{BY_LABEL[fam_metric]}:{fam}"), get(f"items:{fam}"))
    raise KeyError(name)


def _denominators(name: str) -> tuple[str, ...]:
    """The counts a metric divides by; the first is its support."""
    if name == "F05":
        return ("flags", "refs")
    if name in RATIOS:
        return (RATIOS[name][1],)
    fam_metric, fam = name.split(":", 1)
    if fam_metric in BY_LABEL:
        return (f"items:{fam}",)
    return (f"{'flags' if fam_metric == 'P' else 'refs'}:{fam}",)


def support(t: Table, name: str) -> float:
    return t.total(_denominators(name)[0])


def clusters(t: Table, name: str) -> np.ndarray:
    """Which groups hold any of the metric's denominators: the clusters behind its value."""
    cols = [t.col[k] for k in _denominators(name) if k in t.col]
    return t.m[:, cols].sum(axis=1) > 0 if cols else np.zeros(len(t.groups), dtype=bool)


def _betacf(a: float, b: float, x: float) -> float:
    """Continued fraction of the incomplete beta function (Numerical Recipes 6.4, Lentz)."""
    clamp = lambda v: v if abs(v) > 1e-300 else 1e-300  # noqa: E731
    c, d = 1.0, 1 / clamp(1 - (a + b) * x / (a + 1))
    h = d
    for m in range(1, 300):
        for aa in (m * (b - m) * x / ((a + 2 * m - 1) * (a + 2 * m)),
                   -(a + m) * (a + b + m) * x / ((a + 2 * m) * (a + 2 * m + 1))):
            d = 1 / clamp(1 + aa * d)
            c = clamp(1 + aa / c)
            h *= d * c
        if abs(d * c - 1) < 1e-14:
            break
    return h


def t_two_sided(t: float, df: float) -> float:
    """Two-sided p-value of Student's t: the regularised incomplete beta I_x(df/2, 1/2)."""
    a, b, x = df / 2, 0.5, df / (df + t * t)
    if x >= 1:
        return 1.0
    front = math.exp(math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b) + a * math.log(x) + b * math.log1p(-x))
    if x < (a + 1) / (a + b + 2):
        return min(1.0, front * _betacf(a, b, x) / a)
    return min(1.0, 1 - front * _betacf(b, a, 1 - x) / b)


def metric_names(t: Table) -> list[str]:
    names = ["P", "P_any", "R", "R_grammar", "R_target", "F05", "CP", "CR", "FA", "clean_flagged", "flipback",
             "sent_flagged", "pair"]
    fams = sorted({k.split(":", 1)[1] for k in t.keys if k.startswith("refs:")})
    flag_fams = sorted({k.split(":", 1)[1] for k in t.keys if k.startswith("flags:")})
    labels = sorted({k.split(":", 1)[1] for k in t.keys if k.startswith("items:")})
    return (names + [f"R:{f}" for f in fams] + [f"CR:{f}" for f in fams] + [f"P:{f}" for f in flag_fams]
            + [f"{m}:{x}" for x in labels for m in BY_LABEL])


def summarise(t: Table, w: np.ndarray) -> dict[str, dict]:
    """Every metric with its point value, 95% interval and support (the denominator)."""
    point = {k: np.array([t.total(k)]) for k in t.keys}
    boot = t.sums(w)
    out = {}
    for name in metric_names(t):
        n = support(t, name)
        if not n:
            continue
        v = float(values(point, name)[0]) if point else float("nan")
        bv = values(boot, name)
        lo, hi = (np.nanpercentile(bv, [2.5, 97.5]) if np.isfinite(bv).any() else (np.nan, np.nan))
        out[name] = {"value": v, "lo": float(lo), "hi": float(hi), "n": n, "enough": n >= MIN_N}
    return out


def compare(a: Table, b: Table, w: np.ndarray, name: str) -> dict | None:
    """Paired difference b - a on the same resamples (groups must match)."""
    if a.groups != b.groups:
        raise ValueError("paired comparison needs the same groups")
    g = int((clusters(a, name) | clusters(b, name)).sum())
    if min(support(a, name), support(b, name)) < MIN_N or g < 2:
        return None
    pa = {k: np.array([a.total(k)]) for k in a.keys}
    pb = {k: np.array([b.total(k)]) for k in b.keys}
    d = float(values(pb, name)[0] - values(pa, name)[0])
    bd = values(b.sums(w), name) - values(a.sums(w), name)
    bd = bd[np.isfinite(bd)]
    if not len(bd):
        return None
    lo, hi = np.percentile(bd, [2.5, 97.5])
    se = float(bd.std(ddof=1)) * math.sqrt(g / (g - 1)) if len(bd) > 1 else 0.0
    p = (1.0 if d == 0 else 0.0) if se == 0 else t_two_sided(abs(d) / se, g - 1)
    return {"diff": d, "lo": float(lo), "hi": float(hi), "p": float(p), "groups": g}


def holm(results: list[dict]) -> None:
    """Adds ``p_holm`` and ``real`` to each comparison, correcting each ``tier`` apart."""
    for tier in {r.get("tier", "headline") for r in results}:
        rows = [r for r in results if r.get("tier", "headline") == tier]
        rows.sort(key=lambda r: r["p"])
        m, running = len(rows), 0.0
        for rank, r in enumerate(rows):
            running = max(running, min(1.0, (m - rank) * r["p"]))
            r["p_holm"] = running
            r["real"] = running < 0.05 and (r["lo"] > 0 or r["hi"] < 0)
