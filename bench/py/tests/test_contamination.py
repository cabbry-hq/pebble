import json
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from pebble_bench import contamination

SEEN = "The cat sat quietly on the old mat all afternoon."
UNSEEN = "A dog barked at nobody in particular that evening."
LONG = "one two three four five six seven eight nine ten eleven twelve thirteen fourteen"


class Contamination(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.root = Path(self.dir.name) / "train"
        self.root.mkdir()
        (self.root / "a.jsonl").write_text(json.dumps({"text": f"{SEEN} Then {LONG} words."}) + "\n")
        patches = [mock.patch.object(contamination, "ROOTS", [self.root]),
                   mock.patch.object(contamination, "CACHE", Path(self.dir.name) / "cache"),
                   mock.patch.object(contamination, "JOBS", 1)]
        for p in patches:
            p.start()
            self.addCleanup(p.stop)
        contamination._looked_for.clear()
        contamination._covered.clear()
        self.addCleanup(self.dir.cleanup)

    def test_same_sentence_and_shared_run_of_words(self):
        got = contamination.find({SEEN, f"Count: {LONG}!", UNSEEN})
        self.assertEqual(set(got), {SEEN, f"Count: {LONG}!"})
        self.assertTrue(got[SEEN].startswith("same sentence"))
        self.assertTrue(got[f"Count: {LONG}!"].startswith("13 words in common"))

    def test_a_short_sentence_alone_in_a_field_is_seen(self):
        (self.root / "b.jsonl").write_text(json.dumps({"text": "The dogs runs fast.", "label": "SVA"}) + "\n")
        got = contamination.find({"The dogs runs fast!", "Los perro corre."})
        self.assertEqual(set(got), {"The dogs runs fast!"})

    def test_answers_from_older_reading_rules_are_not_reused(self):
        (self.root / "b.jsonl").write_text(json.dumps({"text": "The dogs runs fast."}) + "\n")
        with mock.patch.object(contamination, "SCAN", contamination.SCAN - 1):
            contamination.find({"The dogs runs fast!"})
        for p in contamination.training_files():  # the older rules saw nothing in either file
            f = contamination._cache_file(p)
            f.write_text(json.dumps({**json.loads(f.read_text()), "hits": {}}))
        trip = contamination.tripwire({"The dogs runs fast!"})
        self.assertEqual((trip["new or changed files"], trip["sentences seen"]), (2, 1))

    def test_where_a_sentence_was_seen_doesnt_depend_on_what_was_cached(self):
        (self.root / "z.jsonl").write_text(json.dumps({"text": SEEN}) + "\n")
        first = contamination.find({SEEN})[SEEN]
        (self.root / "a.jsonl").write_text(json.dumps({"text": f"{SEEN} Again."}) + "\n")  # read again
        self.assertEqual((first, contamination.find({SEEN})[SEEN]), ("same sentence in a.jsonl",) * 2)

    def test_sets_built_apart_share_the_cache(self):
        contamination.find({SEEN})
        contamination.find({UNSEEN})
        trip = contamination.tripwire({SEEN, UNSEEN})
        self.assertEqual((trip["new or changed files"], trip["sentences seen"]), (0, 1))
        (self.root / "b.txt").write_text(f"{UNSEEN}\n")
        trip = contamination.tripwire({SEEN, UNSEEN})
        self.assertEqual((trip["new or changed files"], trip["sentences seen"]), (1, 2))

    def test_changed_file_is_read_again(self):
        contamination.find({SEEN, UNSEEN})
        (self.root / "a.jsonl").write_text(json.dumps({"text": UNSEEN}) + "\n")
        trip = contamination.tripwire({SEEN, UNSEEN})
        self.assertEqual((trip["new or changed files"], trip["sentences seen"]), (1, 1))


if __name__ == "__main__":
    unittest.main()
