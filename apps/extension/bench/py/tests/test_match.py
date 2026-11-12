"""Scoring rules on hand-made items: uv run --no-sync python -I -m unittest discover -s tests"""

import unittest
from collections import Counter

from pebble_bench import items, metrics
from pebble_bench.items import u16
from pebble_bench.match import item_counts


def make(before: str, after: str, lang: str = "en", pre: str = "", post: str = "", others=(), label=None) -> dict:
    """An item as the set builders make it: the sentence inside a paragraph."""
    it, notes = items.make(lang, "t", "g", "test", {}, (pre + before + post, len(pre), len(pre) + len(before)),
                           (pre + after + post, len(pre), len(pre) + len(after)), others, label)
    assert it is not None and not notes, notes
    return it


def flag(text: str, word: str, fixes: list[str], nth: int = 0) -> dict:
    i = -1
    for _ in range(nth + 1):
        i = text.index(word, i + 1)
    return {"s": u16(text, i), "e": u16(text, i + len(word)), "t": word, "c": fixes}


def score(item: dict, error: list[dict], clean: list[dict] | None = None, targets=None) -> Counter:
    out = {"id": "t", "error": error, "clean": clean or []}
    fam = lambda *a: "X"  # noqa: E731
    return item_counts(item, out, "en", {"CONF", "SVA", "DET"}, targets, fam)[0]


class Detection(unittest.TestCase):
    def setUp(self):
        self.it = make("He is taller then his brother and the dogs runs fast.",
                       "He is taller than his brother and the dogs run fast.",
                       pre="First sentence here. ", post=" Last one then.")
        self.text = self.it["sides"]["error"]["text"]

    def test_hit_and_fix(self):
        c = score(self.it, [flag(self.text, "then", ["than"])])
        self.assertEqual((c["flags"], c["tp"], c["cor1"], c["refs"], c["det"], c["fixed"]), (1, 1, 1, 2, 1, 1))

    def test_one_flag_fixing_two_edits_fixes_both(self):
        it = make("I ate a apples today.", "I ate an apple today.")
        text = it["sides"]["error"]["text"]
        c = score(it, [flag(text, "a apples", ["an apple"])])
        self.assertEqual((c["refs"], c["tp"], c["cor1"], c["det"], c["fixed"]), (2, 1, 1, 2, 2))

    def test_wrong_fix_still_detects(self):
        c = score(self.it, [flag(self.text, "runs", ["running"])])
        self.assertEqual((c["tp"], c["cor1"], c["det"], c["fixed"]), (1, 0, 1, 0))

    def test_unconfirmed_and_outside_window(self):
        c = score(self.it, [flag(self.text, "taller", ["tall"]), flag(self.text, "then", ["than"], nth=1)])
        self.assertEqual((c["flags"], c["tp"]), (1, 0))  # the second "then" is in the context

    def test_families_and_targets(self):
        c = score(self.it, [flag(self.text, "runs", ["run"])], targets={"SVA"})
        self.assertEqual((c["refs:CONF"], c["refs:SVA"], c["det:SVA"], c["refs_t"], c["det_t"]), (1, 1, 1, 1, 1))

    def test_flip_back_on_clean_side(self):
        clean = self.it["sides"]["clean"]["text"]
        c = score(self.it, [], [flag(clean, "than", ["then"]), flag(clean, "fast", ["quickly"])])
        self.assertEqual((c["clean"], c["clean_flags"], c["clean_hit"], c["flipback"]), (1, 2, 1, 1))


class Insertions(unittest.TestCase):
    def test_missing_word_either_side(self):
        it = make("I saw cat in the garden.", "I saw the cat in the garden.")
        t = it["sides"]["error"]["text"]
        for word, fix in (("cat", "the cat"), ("saw", "saw the")):
            c = score(it, [flag(t, word, [fix])])
            self.assertEqual((c["tp"], c["cor1"], c["fixed"]), (1, 1, 1), word)
        c = score(it, [flag(t, "garden", ["the garden"])])
        self.assertEqual(c["tp"], 0)


class Offsets(unittest.TestCase):
    def test_astral_characters_before_window(self):
        it = make("Los niña fue a la casa.", "Las niñas fueron a la casa.", lang="es", pre="Hola 😀 amigos. ")
        t = it["sides"]["error"]["text"]
        f = flag(t, "fue", ["fueron"])
        self.assertEqual(f["s"], t.index("fue") + 1)  # one astral char before: UTF-16 is one ahead
        out = {"id": "t", "error": [f], "clean": []}
        c = item_counts(it, out, "es", {"SVA"}, None, lambda *a: "X")[0]
        self.assertEqual((c["tp"], c["cor1"]), (1, 1))

    def test_wrong_offsets_fail_loudly(self):
        it = make("He is taller then his brother.", "He is taller than his brother.")
        bad = {"s": 0, "e": 2, "t": "then", "c": []}
        with self.assertRaises(ValueError):
            score(it, [bad])


class Bootstrap(unittest.TestCase):
    def table(self, hits: list[int]) -> metrics.Table:
        return metrics.Table({f"g{i}": Counter(flags=2, tp=h, refs=2, det=h) for i, h in enumerate(hits)})

    def test_interval_contains_point(self):
        t = self.table([1, 2, 0, 1, 2, 1] * 10)
        m = metrics.summarise(t, metrics.resamples(t.groups, "x"))["P"]
        self.assertTrue(m["lo"] <= m["value"] <= m["hi"])
        self.assertAlmostEqual(m["value"], 7 / 12)

    def test_same_system_is_not_a_difference(self):
        t = self.table([1, 2, 0, 1, 2, 1] * 10)
        got = metrics.compare(t, t, metrics.resamples(t.groups, "x"), "P")
        self.assertEqual((got["diff"], got["lo"], got["hi"]), (0.0, 0.0, 0.0))

    def test_clear_difference_is_real_after_holm(self):
        a, b = self.table([0, 1] * 40), self.table([2, 1] * 40)
        w = metrics.resamples(a.groups, "x")
        comps = [metrics.compare(a, b, w, "P"), metrics.compare(a, a, w, "P")]
        metrics.holm(comps)
        self.assertEqual([c["real"] for c in comps], [True, False])

    def test_clear_difference_survives_hundreds_of_comparisons(self):
        # p from counting resamples bottoms out at 1/B; Holm over 300 would then hide everything
        a, b = self.table([0, 1] * 40), self.table([2, 1] * 40)
        w = metrics.resamples(a.groups, "x")
        comps = [metrics.compare(a, b, w, "P")] + [metrics.compare(a, a, w, "P") for _ in range(299)]
        metrics.holm(comps)
        self.assertTrue(comps[0]["real"])
        self.assertFalse(any(c["real"] for c in comps[1:]))

    def test_tiers_are_corrected_apart(self):
        a, b = self.table([0, 1] * 40), self.table([1, 1] * 40)
        w = metrics.resamples(a.groups, "x")
        main = {**metrics.compare(a, b, w, "P"), "tier": "headline"}
        rest = [{**metrics.compare(a, a, w, "P"), "tier": "breakdown"} for _ in range(500)]
        metrics.holm([main] + rest)
        self.assertLess(main["p_holm"], 0.05)


class Pairs(unittest.TestCase):
    def test_pair_right_only_when_clean_side_quiet(self):
        it = make("The women talks.", "The woman talks.", label="irregular_2")
        t, ct = it["sides"]["error"]["text"], it["sides"]["clean"]["text"]
        on_verb = flag(t, "talks", ["talk"])  # the other end of the agreement: still a right pair
        c = score(it, [on_verb])
        self.assertEqual((c["pair"], c["pair:irregular_2"], c["hit:irregular_2"], c["items:irregular_2"]), (1, 1, 1, 1))
        self.assertEqual(c["det"], 0)  # not on the word the pair changed
        c = score(it, [on_verb], [flag(ct, "talks", ["talk"])])
        self.assertEqual((c["pair"], c["pair:irregular_2"]), (0, 0))

    def test_pair_metric_by_label(self):
        t = metrics.Table({"a": Counter({"items": 2, "pair": 1, "items:x": 2, "pair:x": 1, "hit:x": 2}),
                           "b": Counter({"items": 1, "pair": 1, "items:x": 1, "pair:x": 1, "hit:x": 1})})
        got = metrics.summarise(t, metrics.resamples(t.groups, "x"))
        self.assertAlmostEqual(got["pair"]["value"], 2 / 3)
        self.assertAlmostEqual(got["PAIR:x"]["value"], 2 / 3)
        self.assertAlmostEqual(got["S:x"]["value"], 1.0)


class References(unittest.TestCase):
    def test_second_reference_widens_any_precision_only(self):
        it = make("She go to school yesterday.", "She went to school yesterday.", others=("She goes to school yesterday.",))
        self.assertEqual(len(it["refs"]), 2)
        self.assertNotIn("cstart", it["refs"][1][0])
        t = it["sides"]["error"]["text"]
        c = score(it, [flag(t, "yesterday", ["today"])])
        self.assertEqual((c["tp"], c["tp_any"]), (0, 0))
        c = score(it, [flag(t, "go", ["goes"])])
        self.assertEqual((c["tp"], c["tp_any"], c["cor1"]), (1, 1, 0))


if __name__ == "__main__":
    unittest.main()
