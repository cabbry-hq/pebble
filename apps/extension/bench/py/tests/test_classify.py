import unittest

from pebble_bench.classify import apply, edits
from pebble_bench.classify_es import inflected


def summary(orig: str, cor: str, lang: str) -> list[tuple[str, str, str]]:
    found = edits(orig, cor, lang)
    assert found is not None and apply(orig, found) == cor
    return [(e["orig"], e["fix"], e["family"]) for e in found]


class ConfusionSwaps(unittest.TestCase):
    """A confusion-set swap is one CONF edit, however the tokeniser cuts its words."""

    def test_english_contraction_split_by_errant(self):
        self.assertEqual(summary("Your welcome to stay.", "You're welcome to stay.", "en"),
                         [("Your", "You're", "CONF")])

    def test_english_contractions_errant_already_merges(self):
        self.assertEqual(summary("I think their going.", "I think they're going.", "en"),
                         [("their", "they're", "CONF")])
        self.assertEqual(summary("It's tail was long.", "Its tail was long.", "en"), [("It's", "Its", "CONF")])

    def test_spanish_one_word_to_two_and_back(self):
        self.assertEqual(summary("No entendía porque ella lloraba.", "No entendía por qué ella lloraba.", "es"),
                         [("porque", "por qué", "CONF")])
        self.assertEqual(summary("Lo hizo por qué estaba cansado.", "Lo hizo porque estaba cansado.", "es"),
                         [("por qué", "porque", "CONF")])

    def test_touching_edits_outside_a_set_stay_apart(self):
        self.assertEqual(summary("Va a ver una fiesta.", "Va a haber una fiesta.", "es"), [("ver", "haber", "VERB")])
        self.assertEqual(summary("Your welcome.", "You are welcome.", "en"),
                         [("Your", "You", "PRON"), ("", "are", "VERB")])


class SpanishInflection(unittest.TestCase):
    """Another ending on one stem is MORPH when the tagger can't place it, never SPELL."""

    def test_same_stem_other_ending(self):
        for x, y in [("deliciosa", "deliciosas"), ("habla", "hablas"), ("estudio", "estudié"), ("quieres", "quiero"),
                     ("mi", "mis"), ("mal", "malo")]:
            self.assertTrue(inflected(x, y), (x, y))

    def test_misspelt_plural_and_other_words_are_not(self):
        for x, y in [("animals", "animales"), ("habilidads", "habilidades"), ("es", "está"), ("perro", "gato"),
                     ("la", "lo"), ("publico", "público")]:
            self.assertFalse(inflected(x, y), (x, y))


if __name__ == "__main__":
    unittest.main()
