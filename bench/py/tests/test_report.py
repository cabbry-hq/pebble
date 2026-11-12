import unittest

from pebble_bench import report, report_html


def _m(value, n=1200):
    return {"value": value, "lo": value * 0.5, "hi": value * 1.5, "n": n, "enough": True}


def _comp(a, b, set_id, metric):
    return {"a": a, "b": b, "set": set_id, "metric": metric, "diff": 0.004, "lo": 0.001, "hi": 0.007,
            "p_holm": 0.01, "real": True, "tier": "headline"}


RESULTS = {
    "systems": [{"id": "es-v1", "lang": "es", "kind": "model", "ships": True},
                {"id": "es-v2", "lang": "es", "kind": "model"}],
    "sets": [{"id": "cows-es", "lang": "es", "role": "headline"},
             {"id": "wiki-es-small", "lang": "es", "role": "families"},
             {"id": "multiblimp-es", "lang": "es", "role": "diagnostic"}],
    # false alarms are stored per 1,000 already; shares as fractions
    "scores": {sid: {st: {"locked": {"FA": _m(fa), "clean_flagged": _m(fa / 1000)}}
                     for st in ("cows-es", "wiki-es-small", "multiblimp-es")}
               for sid, fa in (("es-v1", 2.4), ("es-v2", 6.3))},
    "comparisons": {"es": [_comp("es-v1", "es-v2", "cows-es", "FA"), _comp("es-v1", "es-v2", "cows-es", "R"),
                           _comp("es-v1", "es-v2", "multiblimp-es", "FA")]},
}


class CleanHumanText(unittest.TestCase):
    def test_every_human_set_and_no_generated_pairs(self):
        systems, human, comps = report.clean_human(RESULTS, "es")
        self.assertEqual([st["id"] for st in human], ["cows-es", "wiki-es-small"])
        self.assertEqual([(c["set"], c["metric"]) for c in comps], [("cows-es", "FA")])

    def test_each_system_has_a_row_with_intervals(self):
        text = "\n".join(report.clean_section(RESULTS, "es"))
        self.assertIn("| es-v1 ★ | 2.4 (1.2–3.6) | 0.2 (0.1–0.4) |", text)
        self.assertIn("| es-v2 | 6.3 (3.1–9.4) |", text)
        self.assertIn("cows-es /1k (n=1200)", text)
        self.assertNotIn("multiblimp-es /1k", text)

    def test_the_page_shows_it_too(self):
        page = report_html.clean_table(RESULTS, "es")
        self.assertIn("False alarms on clean human text", page)
        self.assertIn("es-v1 → es-v2", page)


if __name__ == "__main__":
    unittest.main()
