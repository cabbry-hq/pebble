import csv
import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from pebble_bench import audit


def flags(system: str, words: list[str]) -> list[dict]:
    return [{"system": system, "set": "s", "lang": "en", "text": f"A {w} here.", "start": 2, "end": 2 + len(w),
             "fix": "x"} for w in words]


class Audit(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        for name, path in [("SHEET", Path(d.name) / "sheet.tsv"), ("VERDICTS", Path(d.name) / "audit.json")]:
            p = mock.patch.object(audit, name, path)
            p.start()
            self.addCleanup(p.stop)

    def judge_sheet(self, verdict: str = "fine") -> None:
        with audit.SHEET.open(newline="") as f:
            rows = list(csv.DictReader(f, delimiter="\t"))
        for r in rows:
            r["verdict"] = verdict
        with audit.SHEET.open("w", newline="") as f:
            w = csv.DictWriter(f, fieldnames=audit.COLUMNS, delimiter="\t")
            w.writeheader()
            w.writerows(rows)

    def test_a_judged_sheet_gives_each_run_its_own_sample(self):
        unc = flags("a", [f"a{i}" for i in range(40)]) + flags("b", [f"b{i}" for i in range(10)])
        audit.update(unc)
        self.judge_sheet()
        got = audit.update(unc)["counts"]
        self.assertEqual((got["a"]["s"]["fine"], got["b"]["s"]["fine"]), (audit.PER_RUN, 10))

    def test_a_full_sheet_still_extends_every_run_from_its_start(self):
        unc = flags("a", [f"a{i}" for i in range(40)]) + flags("b", [f"b{i}" for i in range(40)])
        with mock.patch.object(audit, "MAX_OPEN", 10):
            audit.update(unc)
            self.judge_sheet()
            got = audit.update(unc)["counts"]
        self.assertEqual((got["a"]["s"]["fine"], got["b"]["s"]["fine"]), (5, 5))

    def test_verdicts_reached_elsewhere_dont_flood_an_estimate(self):
        shared = [f"s{i}" for i in range(10)]
        audit.VERDICTS.write_text(json.dumps({audit.key(u): "error" for u in flags("b", shared)}))
        got = audit.update(flags("a", shared + [f"a{i}" for i in range(20)]) + flags("b", shared))["counts"]
        self.assertEqual(got["b"]["s"]["error"], 10)  # b's whole sample is judged
        self.assertLess(sum(got.get("a", {}).get("s", {}).values()), 10)  # a counts only its judged start


if __name__ == "__main__":
    unittest.main()
