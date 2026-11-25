"""A slow, caching MediaWiki API client.

Wikimedia rate-limits API clients (https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits):
the request starts of every benchmark process share one lock file and stay at least
``SPACING`` seconds apart (7.5 a minute), a 429 or 503 holds every process back at least
five minutes, and ``maxlag=5`` defers to a lagging cluster. The limit counts per machine,
so while another Pebble job is fetching from Wikipedia the benchmark makes no requests.

Every response is saved under ``~/.cache/pebble-bench/wiki/<wiki>/<kind>/``, keyed by a
hash of its query, optionally reduced first (``reduce``) so user names and unused fields
are never stored. A rebuild reads the cache and never asks twice.

The User-Agent names the tool and carries no personal contact details. Set
``PEBBLE_BENCH_CONTACT`` (a URL or address you choose) to add one, which Wikimedia's
policy asks for and rewards with a higher limit.
"""

import fcntl
import gzip
import hashlib
import json
import os
import re
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable
from pathlib import Path

from ..paths import CACHE, WIKI

_contact = os.environ.get("PEBBLE_BENCH_CONTACT", "").strip()
USER_AGENT = "pebble-grammar-bench/1.0 (offline evaluation set builder; low request rate" + (
    f"; {_contact})" if _contact else ")"
)
SPACING = float(os.environ.get("PEBBLE_BENCH_SPACING", "8.0"))
# Wikimedia ends an API request after about 60 s, so a connection silent for longer has
# stalled (a flaky network does this); giving up on it sooner wastes less of the quota.
READ_TIMEOUT = 75
# Other jobs on this machine that read Wikipedia's API share the same limit (it counts per
# machine): while one runs, the benchmark waits rather than push it into refusals. Known
# jobs count by their module argument; any other program by an argument that is a
# Wikimedia address (curl and the like, mid-request). Only whole arguments count, so a
# prompt that quotes an address (a teacher call copy-editing a talk-page sentence) doesn't.
FETCHER_MODULE = re.compile(r"pebble_ml\.(?:\w+\.)?(?:corpora\w*|realfix\w*|gutendex|wiki\w*|talk\w*)")
WIKIMEDIA_URL = re.compile(r"(?:https?://)?([\w.-]*\b(?:wikipedia|wikimedia|wiktionary|wikisource|wikidata)\.org)\b")
_LOCK = CACHE / "wiki-requests.lock"
stats = {"fetched": 0, "cached": 0, "bytes": 0, "failed": 0, "throttled": 0}


def _key(params: dict) -> str:
    return hashlib.sha1(urllib.parse.urlencode(sorted(params.items())).encode()).hexdigest()[:20]


def fetchers_in(processes: list[list[str]]) -> list[str]:
    """The other Wikipedia fetchers among these processes, each given as its arguments."""
    found = set()
    for args in processes:
        if any(a.startswith("pebble_bench") for a in args):
            continue  # this benchmark's own
        for a in args:
            if FETCHER_MODULE.fullmatch(a):
                found.add(a)
            elif m := WIKIMEDIA_URL.match(a):
                found.add(m.group(1))
    return sorted(found)


def _processes() -> list[list[str]]:
    """Every process's arguments: from /proc, which keeps them apart, or else from ps."""
    proc = Path("/proc")
    if not proc.is_dir():  # words stand in for arguments: a quoted address counts, so it waits more
        ps = subprocess.run(["ps", "-eo", "args"], capture_output=True, text=True).stdout
        return [line.split() for line in ps.splitlines()]
    out = []
    for p in proc.iterdir():
        if p.name.isdigit():
            try:
                out.append((p / "cmdline").read_bytes().decode(errors="replace").split("\0"))
            except OSError:
                continue  # it ended meanwhile
    return out


def _others_fetching() -> list[str]:
    return fetchers_in(_processes())


def _take_turn() -> None:
    """Block until this process may start a request: one start per SPACING, machine-wide,
    and none while another job is fetching from Wikipedia."""
    waited = False
    while others := _others_fetching():
        if not waited:
            print(f"  waiting for {', '.join(others)} to finish with Wikipedia", flush=True)
            waited = True
        time.sleep(60)
    _LOCK.parent.mkdir(parents=True, exist_ok=True)
    with open(_LOCK, "a+") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        f.seek(0)
        text = f.read().strip()
        last = float(text) if text else 0.0
        wait = last + SPACING - time.time()
        if wait > 0:
            time.sleep(wait)
        f.seek(0)
        f.truncate()
        f.write(f"{time.time():.3f}")


def _hold_off(seconds: float) -> None:
    """Push every process's next turn back by ``seconds`` (after a 429)."""
    with open(_LOCK, "a+") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        f.seek(0)
        f.truncate()
        f.write(f"{time.time() + seconds:.3f}")


def cached(wiki: str, kind: str, params: dict) -> dict | None:
    params = {"format": "json", "formatversion": "2", **params}
    dest = WIKI / wiki / kind / f"{_key(params)}.json.gz"
    return json.loads(gzip.decompress(dest.read_bytes())) if dest.exists() else None


def get(
    wiki: str, kind: str, params: dict, reduce: Callable[[dict], dict] | None = None, store: bool = True
) -> dict | None:
    """The (reduced) API answer for ``params`` on ``<wiki>.wikipedia.org``; None on failure.

    ``store=False`` leaves caching to the caller (revision texts are cached one by one)."""
    params = {"format": "json", "formatversion": "2", **params}
    dest = WIKI / wiki / kind / f"{_key(params)}.json.gz"
    if dest.exists():
        stats["cached"] += 1
        return json.loads(gzip.decompress(dest.read_bytes()))
    url = f"https://{wiki}.wikipedia.org/w/api.php?" + urllib.parse.urlencode({**params, "maxlag": "5"})
    for attempt in range(8):
        _take_turn()
        try:
            req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT, "Accept-Encoding": "gzip"})
            with urllib.request.urlopen(req, timeout=READ_TIMEOUT) as r:
                body = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    body = gzip.decompress(body)
            j = json.loads(body)
        except urllib.error.HTTPError as e:
            if e.code in (429, 503):
                stats["throttled"] += 1
                wait = max(float(e.headers.get("Retry-After") or 0), 300.0 * (attempt + 1))
                print(f"  HTTP {e.code} on {kind}; every request waits {wait:.0f}s", flush=True)
                _hold_off(wait)
                continue
            print(f"  HTTP {e.code} on {kind}; skipped", flush=True)
            break
        except (urllib.error.URLError, TimeoutError, ConnectionError, json.JSONDecodeError) as e:
            print(f"  {kind} request failed ({str(e)[:80]}); retrying", flush=True)
            time.sleep(20 * (attempt + 1))
            continue
        code = j.get("error", {}).get("code")
        if code == "maxlag":
            _hold_off(10.0 * (attempt + 1))
            continue
        if code:
            print(f"  API error {code} on {kind}; skipped", flush=True)
            break
        if reduce:
            j = reduce(j)
        if store:
            dest.parent.mkdir(parents=True, exist_ok=True)
            tmp = dest.with_suffix(".part")
            tmp.write_bytes(gzip.compress(json.dumps(j, ensure_ascii=False).encode()))
            tmp.rename(dest)
        stats["fetched"] += 1
        stats["bytes"] += len(body)
        return j
    stats["failed"] += 1
    return None
