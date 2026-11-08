"""Finding candidate corrections in Wikipedia's revision history.

Two sources, kept apart as two strata:

* ``fix``: edits whose summary says they fix typos, grammar, spelling or wording, from
  ``list=allrevisions`` read at random moments between July 2021 and September 2026
  (the ``mw-reverted`` tag, which marks edits later undone, exists across that span).
  This stratum is the representative one: every metric is reported on it.
* ``small``: edits of at most three bytes with any summary, from the last month of
  recent changes (``rcshow=!bot``). Most are not grammar fixes; the build keeps only
  those whose change falls in a family a checker targets (agreement, confusables,
  Spanish accents and gender/number), so this stratum is reported per family only.

Both drop bots, tool-assisted edits (AWB, JWB, WPCleaner, Replacer), reverts and
reverted edits, respellings into a regional variety, and edits of articles a model
trained on.
"""

import datetime as dt
import random
import re

from . import api

KEYWORDS = {
    "en": re.compile(
        r"typo|grammar|grammer|grammatical|spelling|spelt|misspel|copy ?edit|\bc/?e\b|wording|"
        r"word choice|\btense\b|phrasing|proofread|\barticle usage\b|subject[- ]verb|\bplural\b|"
        r"\bsingular\b|\bfix(?:ed|es)? (?:a |the )?(?:word|sentence|verb|preposition|article)",
        re.I,
    ),
    "es": re.compile(
        r"ortogr|gram[aá]tic|errat|tilde|acentu|correc|corrij|typo|concordancia|redacci[oó]n|"
        r"\bfaltas?\b|\berror(?:es)?\b|\bplural\b|\bsingular\b",
        re.I,
    ),
}
TOOLS = re.compile(
    r"\bAWB\b|AutoWikiBrowser|\bJWB\b|WPCleaner|Replacer|\bbot\b|typo\(s\) fixed|RETF|\brvv?\b|"
    r"revert|undid|\bundo\b|deshech|deshac|revertid|reversi[oó]n|vandal",
    re.I,
)
REGIONAL = re.compile(
    r"\b(?:NZ|UK|US|British|American|Australian|Canadian|Indian|Commonwealth|Oxford)\b[ -]"
    r"(?:English|spelling)|ENGVAR|\bvariedad\b|\bvoseo\b",
    re.I,
)
TAGS_OUT = re.compile(r"revert|undo|rollback|blank|replace|awb|jwb|replacer|wpcleaner|bot", re.I)
MAX_SIZE = 80_000  # bytes of wikitext; larger articles cost too much to download twice
FIX_SPAN = ("2021-07-01T00:00:00Z", "2026-09-30T00:00:00Z")
RC_ANCHOR = "2026-11-07T00:00:00Z"  # recent changes are read from the 29 days before this


def _ts(s: str) -> dt.datetime:
    return dt.datetime.fromisoformat(s.replace("Z", "+00:00"))


def _iso(t: dt.datetime) -> str:
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")


def moments(wiki: str, stratum: str, n: int) -> list[str]:
    """``n`` reproducible random timestamps for one wiki and stratum."""
    rng = random.Random(f"pebble-bench:{wiki}:{stratum}")
    if stratum == "fix":
        a, b = (_ts(x) for x in FIX_SPAN)
    else:
        b = _ts(RC_ANCHOR)
        a = b - dt.timedelta(days=29)
    span = (b - a).total_seconds()
    return [_iso(a + dt.timedelta(seconds=rng.random() * span)) for _ in range(n)]


def _reduce_allrev(j: dict) -> dict:
    out = []
    for pg in j.get("query", {}).get("allrevisions", []):
        for r in pg.get("revisions", []):
            out.append({
                "title": pg["title"], "pageid": pg["pageid"], "revid": r["revid"],
                "parentid": r.get("parentid", 0), "timestamp": r["timestamp"],
                "comment": r.get("comment", ""), "size": r.get("size", 0), "tags": r.get("tags", []),
                "botlike": bool(re.search(r"bot\b", r.get("user", ""), re.I)),
            })
    return {"revisions": out}


def _reduce_rc(j: dict) -> dict:
    out = []
    for r in j.get("query", {}).get("recentchanges", []):
        out.append({
            "title": r["title"], "pageid": r["pageid"], "revid": r["revid"],
            "parentid": r.get("old_revid", 0), "timestamp": r["timestamp"],
            "comment": r.get("comment", ""), "size": r.get("newlen", 0),
            "delta": r.get("newlen", 0) - r.get("oldlen", 0), "tags": r.get("tags", []), "botlike": False,
        })
    return {"revisions": out}


def listing(wiki: str, stratum: str, moment: str) -> list[dict]:
    """The revisions listed just before ``moment`` (500 at most)."""
    if stratum == "fix":
        params = {
            "action": "query", "list": "allrevisions", "arvnamespace": "0", "arvlimit": "500",
            "arvprop": "ids|timestamp|comment|size|tags|user", "arvstart": moment, "arvdir": "older",
        }
        j = api.get(wiki, "allrevisions", params, reduce=_reduce_allrev)
    else:
        params = {
            "action": "query", "list": "recentchanges", "rcnamespace": "0", "rctype": "edit",
            "rcshow": "!bot", "rclimit": "500", "rcprop": "title|ids|sizes|comment|tags|timestamp",
            "rcstart": moment, "rcdir": "older",
        }
        j = api.get(wiki, "recentchanges", params, reduce=_reduce_rc)
    return (j or {}).get("revisions", [])


def why_not(r: dict, wiki: str, stratum: str, titles: set[str], revids: set[int]) -> str | None:
    """Why a listed revision is not a candidate, or None when it is."""
    comment = r["comment"]
    if r["botlike"] or TOOLS.search(comment) or any(TAGS_OUT.search(t) for t in r["tags"]):
        return "bot, tool or revert"
    if REGIONAL.search(comment):
        return "regional variety"
    if not r["parentid"]:
        return "page creation"
    if stratum == "fix" and not KEYWORDS[wiki].search(comment):
        return "summary"
    if stratum == "small" and abs(r.get("delta", 99)) > 3:
        return "size change"
    if r["size"] > MAX_SIZE:
        return "article too long"
    if r["title"] in titles:
        return "trained-on article"
    if r["revid"] in revids or r["parentid"] in revids:
        return "used by realfix"
    return None
