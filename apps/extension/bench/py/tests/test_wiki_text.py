"""Wikitext to benchmark rows: uv run --no-sync python -I -m unittest discover -s tests"""

import unittest
from collections import Counter

from pebble_bench.wiki.extract import rows
from pebble_bench.wiki.text import acceptable, plain, word_change


class Templates(unittest.TestCase):
    def test_footnotes_and_maintenance_tags_go_wherever_they_are(self):
        self.assertEqual(plain("The city grew{{cn|date=May 2020}} fast.{{sfn|Smith|2005|p=4}}"), "The city grew fast.")

    def test_a_template_between_sentences_goes(self):
        got = plain("Vivían allí.{{Harvnp|Assmann|2001|pp=1-5}} Estas fuerzas eran divinas.")
        self.assertEqual(got, "Vivían allí. Estas fuerzas eran divinas.")
        got = plain("It ended.{{harvnp|A|1}}{{harvnp|B|2}} The next one began.")
        self.assertEqual(got, "It ended. The next one began.")

    def test_a_template_that_renders_words_leaves_a_hole_no_sentence_passes(self):
        for wikitext, lang in [
            ("The river is about {{convert|5|km}} long and very old.", "en"),
            ("La iglesia fue construida en el {{siglo|XVI||s}} por los monjes.", "es"),
            ("The capital city was founded in 1990. {{nihongo|Tokyo|東京}} is big.", "en"),
            ("He said that the game{{'}}s ending was very sad indeed.", "en"),
            ("Se usan para los nombres. {{Nihongo|Escritura de dedos|空書}} (en el aire) también se usa.", "es"),
        ]:
            got = plain(wikitext)
            self.assertFalse(any(acceptable(s, lang) for s in got.split(". ")), got)

    def test_a_footnote_takes_what_it_wraps_with_it(self):
        self.assertEqual(plain("It grew fast.{{efn|About {{convert|5|km}} a year.}}"), "It grew fast.")


class Rows(unittest.TestCase):
    def _rows(self, old: str, new: str, lang: str = "en") -> tuple[list[dict], Counter]:
        why: Counter = Counter()
        return rows(old, new, lang, why), why

    def test_a_one_word_fix_becomes_a_row_with_its_paragraph_around_it(self):
        old = "The town lies on a river. Its people is mostly farmers by trade. The river floods in spring."
        new = "The town lies on a river. Its people are mostly farmers by trade. The river floods in spring."
        got, _ = self._rows(old, new)
        self.assertEqual(len(got), 1)
        b, a = got[0]["before"], got[0]["after"]
        self.assertEqual(b["text"][b["start"] : b["end"]], "Its people is mostly farmers by trade.")
        self.assertEqual(a["text"][a["start"] : a["end"]], "Its people are mostly farmers by trade.")
        self.assertEqual(b["text"], old)

    def test_a_neighbour_with_a_hole_is_left_out_of_the_context(self):
        old = "It is about {{convert|5|km}} long. Its people is mostly farmers by trade. The river floods in spring."
        new = "It is about {{convert|5|km}} long. Its people are mostly farmers by trade. The river floods in spring."
        got, _ = self._rows(old, new)
        self.assertEqual(len(got), 1)
        self.assertTrue(got[0]["before"]["text"].startswith("Its people is"), got[0]["before"]["text"])

    def test_a_fixed_sentence_with_a_hole_is_not_a_row(self):
        old = "Its people is mostly farmers, about {{convert|5|km}} from here."
        new = "Its people are mostly farmers, about {{convert|5|km}} from here."
        got, why = self._rows(old, new)
        self.assertEqual(got, [])
        self.assertEqual(why["sentence test"], 1)


class WordChange(unittest.TestCase):
    def test_reasons(self):
        self.assertIsNone(word_change("Its people is mostly farmers.", "Its people are mostly farmers."))
        self.assertEqual(word_change("It was built in 1901 by them.", "It was built in 1902 by them."), "number")
        self.assertEqual(word_change("It was built by the Smith family.", "It was built by the Jones family."), "name")
        self.assertEqual(word_change("It was the color of the sky.", "It was the colour of the sky."),
                         "regional spelling")
        self.assertEqual(word_change("it was the end of an era.", "It was the end of an era."), "case")
        self.assertEqual(word_change("It was the end of an era.", "It was the End of an era."), "name")
        self.assertEqual(word_change("A b c d e f.", "A x y z w f."), "more than three words")


if __name__ == "__main__":
    unittest.main()
