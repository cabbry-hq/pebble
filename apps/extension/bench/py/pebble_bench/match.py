"""Scoring one checker's flags on one item: counts the metrics are sums of.

Only flags that overlap the scored window count; the context around it is there so the
checker sees what it would see in a real field. Rules (``bench/README.md`` has the why):

* **Detection.** A flag detects a reference edit when their spans share a character
  (a missing word's span is the word on either side of the gap). A flag that detects none
  of the first reference's edits is unconfirmed: a false alarm or an error the editor
  left alone, which the strict precision counts against the checker.
* **Correction.** A flag corrects an edit when putting its first suggestion in its place
  gives the same text as applying the edit (or all the edits it overlaps), over the
  stretch both cover. Whitespace runs and curly quotes are compared loosely.
* **Clean side.** Any flag on the corrected sentence is a false alarm; one on the words
  the editor changed (``cstart``/``cend``) also undoes the correction.
* **Pairs.** An item is a right pair when its error sentence has a flag and its corrected
  sentence none; items with a ``label`` (generated pairs) are also counted per label.

Offsets in set and run files are UTF-16 code units (JavaScript's); they are converted to
Python's code points here, and every flag's text is checked against the item's text so a
wrong conversion fails loudly instead of skewing scores.
"""

from collections import Counter

from . import classify


class Offsets:
    """UTF-16 offset -> code point index for one text."""

    def __init__(self, text: str):
        self.text = text
        self.table: list[int] | None = None
        if any(ord(ch) > 0xFFFF for ch in text):
            self.table = []
            for i, ch in enumerate(text):
                self.table += [i] * (2 if ord(ch) > 0xFFFF else 1)
            self.table.append(len(text))

    def __call__(self, u: int) -> int:
        return u if self.table is None else self.table[u]


def _overlap(s1: int, e1: int, s2: int, e2: int) -> bool:
    if s1 == e1:
        return s2 <= s1 <= e2
    if s2 == e2:
        return s1 <= s2 <= e1
    return s1 < e2 and s2 < e1


def _loose(s: str) -> str:
    return " ".join(s.replace("’", "'").replace("‘", "'").replace("“", '"').replace("”", '"').split())


def corrects(text: str, s: int, e: int, fix: str, refs: list[dict]) -> bool:
    """Does replacing text[s:e] with ``fix`` do what applying ``refs`` does?"""
    lo, hi = min([s] + [r["a0"] for r in refs]), max([e] + [r["a1"] for r in refs])
    want = classify.apply(text[lo:hi], [{**r, "a0": r["a0"] - lo, "a1": r["a1"] - lo} for r in refs])
    return _loose(text[lo:s] + fix + text[e:hi]) == _loose(want)


def _py_refs(edits: list[dict], err: Offsets, clean: Offsets | None) -> list[dict]:
    out = []
    for r in edits:
        x = {**r, **{k: err(r[k]) for k in ("start", "end", "a0", "a1")}}
        if clean is not None and "cstart" in r:
            x["cstart"], x["cend"] = clean(r["cstart"]), clean(r["cend"])
        out.append(x)
    return out


def _in_window(flags: list[dict], conv: Offsets, window: list[int]) -> list[dict]:
    """The flags overlapping the window, in code points, each checked against the text."""
    ws, we = conv(window[0]), conv(window[1])
    out = []
    for f in flags:
        s, e = conv(f["s"]), conv(f["e"])
        if conv.text[s:e] != f["t"]:
            raise ValueError(f"flag text {f['t']!r} isn't the text at {f['s']}-{f['e']}: {conv.text[s:e]!r}")
        if _overlap(s, e, ws, we):
            out.append({**f, "s": s, "e": e})
    return out


def item_counts(item: dict, out: dict, lang: str, grammar: set[str], targets: set[str] | None,
                flag_family) -> tuple[Counter, list[dict]]:
    """Counts for one item, and its unconfirmed flags (for the hand-audit sheet)."""
    c: Counter = Counter()
    err = item["sides"]["error"]
    conv = Offsets(err["text"])
    clean = item["sides"].get("clean")
    cconv = Offsets(clean["text"]) if clean else None
    refs = [_py_refs(r, conv, cconv) for r in item["refs"]]
    ref0 = refs[0]
    flags = _in_window(out["error"], conv, err["window"])
    text = err["text"]
    ws, we = conv(err["window"][0]), conv(err["window"][1])
    unconfirmed = []
    whole: list[bool] = []  # per flag: its first suggestion does every edit it overlaps at once

    label = item.get("label")
    c["items"] += 1
    c["err_hit"] += bool(flags)
    if label:
        c[f"items:{label}"] += 1
        c[f"hit:{label}"] += bool(flags)
    for f in flags:
        hit0 = [r for r in ref0 if _overlap(f["s"], f["e"], r["start"], r["end"])]
        hit_any = any(any(_overlap(f["s"], f["e"], r["start"], r["end"]) for r in ref) for ref in refs)
        top = f["c"][0] if f["c"] else None
        whole.append(bool(top is not None and hit0 and corrects(text, f["s"], f["e"], top, hit0)))
        good = whole[-1] or (top is not None and any(corrects(text, f["s"], f["e"], top, [r]) for r in hit0))
        s, e = max(f["s"], ws), min(f["e"], we)
        fam = flag_family(text[ws:we], s - ws, e - ws, top, lang) if top is not None else "UNK"
        c["flags"] += 1
        c["tp"] += bool(hit0)
        c["tp_any"] += hit_any
        c["cor1"] += bool(good)
        c[f"flags:{fam}"] += 1
        c[f"tp:{fam}"] += bool(hit0)
        if not hit_any:
            unconfirmed.append({"text": text[ws:we], "start": s - ws, "end": e - ws, "fix": top, "lang": lang})

    for r in ref0:
        over = [i for i, f in enumerate(flags) if _overlap(f["s"], f["e"], r["start"], r["end"])]
        # fixed by a flag that does this edit alone, or this edit with the others it overlaps
        fixed = any(whole[i] or (flags[i]["c"] and corrects(text, flags[i]["s"], flags[i]["e"], flags[i]["c"][0], [r]))
                    for i in over)
        fam = r["family"]
        c["refs"] += 1
        c["det"] += bool(over)
        c["fixed"] += fixed
        c[f"refs:{fam}"] += 1
        c[f"det:{fam}"] += bool(over)
        c[f"fixed:{fam}"] += fixed
        if fam in grammar:
            c["refs_g"] += 1
            c["det_g"] += bool(over)
        if targets is not None and fam in targets:
            c["refs_t"] += 1
            c["det_t"] += bool(over)

    if clean is not None and cconv is not None:
        cflags = _in_window(out.get("clean") or [], cconv, clean["window"])
        c["clean"] += 1
        c["clean_flags"] += len(cflags)
        c["clean_hit"] += bool(cflags)
        c["flipback"] += any(_overlap(f["s"], f["e"], r["cstart"], r["cend"]) for f in cflags for r in ref0)
        right = bool(flags) and not cflags
        c["pair"] += right
        if label:
            c[f"pair:{label}"] += right
    return c, unconfirmed
