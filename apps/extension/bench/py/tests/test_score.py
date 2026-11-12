import json
import tempfile
import unittest
from pathlib import Path

from pebble_bench.score import pairs, targets


def system(id, kind, ships=False, parts=None, folder=None):
    return {"id": id, "lang": "en", "kind": kind, "ships": ships, "parts": parts, "folder": folder}


class Pairs(unittest.TestCase):
    def test_versions_shipping_and_merged(self):
        systems = [
            system("harper", "harper"),
            system("m1", "model"), system("m2", "model", ships=True), system("m3", "model"),
            system("gec", "module"),
            system("h+m1", "merged", parts=["harper", "m1"]),
            system("h+m2", "merged", ships=True, parts=["harper", "m2"]),
            system("h+m3", "merged", parts=["harper", "m3"]),
            {**system("es1", "model", ships=True), "lang": "es"},
        ]
        self.assertEqual(pairs(systems, "en"), [
            ("m1", "m2"), ("m2", "m3"),          # consecutive models
            ("h+m1", "h+m2"), ("h+m2", "h+m3"),  # consecutive merged
            ("m2", "gec"),                       # a module against the model that ships
            ("harper", "h+m1"), ("harper", "h+m2"), ("harper", "h+m3"),
        ])
        self.assertEqual(pairs(systems, "es"), [])

    def test_first_version_is_compared_with_the_shipping_one(self):
        systems = [system("a", "model"), system("b", "model"), system("c", "model", ships=True)]
        self.assertEqual(pairs(systems, "en"), [("a", "b"), ("b", "c"), ("a", "c")])


class Targets(unittest.TestCase):
    def test_merged_system_claims_its_models_families(self):
        with tempfile.TemporaryDirectory() as d:
            (Path(d) / "labels.json").write_text(json.dumps({"thresholds": {"SVA": 0.5, "CONF": 0.4}}))
            systems = {"harper": system("harper", "harper"), "m": system("m", "model", folder=d)}
            systems["h+m"] = system("h+m", "merged", parts=["harper", "m"])
            self.assertEqual(targets(systems["h+m"], systems), {"SVA", "CONF"})
            self.assertIsNone(targets(systems["harper"], systems))

    def test_a_models_accent_family_is_verb_accents(self):
        with tempfile.TemporaryDirectory() as d:
            thresholds = {"CONF": 0.9, "ACC": 0.9, "GN": 0.9, "SVA": 0.9}
            (Path(d) / "labels.json").write_text(json.dumps({"thresholds": thresholds}))
            es = system("es", "model", folder=d)
            self.assertEqual(targets(es, {"es": es}), {"CONF", "ACC:VERB", "GN", "SVA"})


if __name__ == "__main__":
    unittest.main()
