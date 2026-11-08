"""Set builders' pure parts: uv run --no-sync python -I -m unittest discover -s tests"""

import unittest

from pebble_bench.sets import cows, minimal


class CowsText(unittest.TestCase):
    def test_mac_roman_damage_is_repaired(self):
        damaged = "Hay una niña llamada María.".encode("mac_roman").decode("cp1252")
        self.assertEqual(damaged, "Hay una ni–a llamada Mar’a.")
        self.assertEqual(cows.tidy(damaged), "Hay una niña llamada María.")

    def test_damage_next_to_real_accents_is_refused(self):
        self.assertIsNone(cows.tidy("Hay una ni–a llamada Mar’a. Está aquí."))

    def test_possessives_and_spaces_are_left_alone(self):
        self.assertEqual(cows.tidy("Canta en Destiny’s Child.  Es  famosa.\r\n\r\nSí."),
                         "Canta en Destiny’s Child. Es famosa.\nSí.")

    def test_sentences_and_paragraphs(self):
        text = "¡Hola! Me llamo Ana.\nVivo en “Davis.” Es bonito"
        got = [text[s:e] for _, s, e in cows.sentences(text)]
        self.assertEqual(got, ["¡Hola!", "Me llamo Ana.", "Vivo en “Davis.”", "Es bonito"])

    def test_alignment_keeps_one_to_one_and_skips_merges(self):
        essay = ["Yo es estudiante.", "Me gusta la playa.", "Tengo un perro.", "El perro es grande."]
        fixed = ["Yo soy estudiante.", "Me gusta la playa.", "Tengo un perro y es grande."]
        beads = cows.align(essay, fixed)
        self.assertEqual({i: j for i, (j, _) in beads.items()}, {0: 0, 1: 1})


class MultiBlimp(unittest.TestCase):
    def test_swap_goes_into_the_original_text(self):
        row = {"sen": "Si después de el partido nos vemos no será porque alguien no lo ha advertido.",
               "wrong_sen": "Si después de el partido nos vemos no serán porque alguien no lo ha advertido.",
               "metadata": str({"sent_id": "x", "text": "Si después del partido nos vemos no será porque alguien no "
                                                        "lo ha advertido."})}
        good, bad = minimal._swap(row)
        self.assertEqual(good, "Si después del partido nos vemos no será porque alguien no lo ha advertido.")
        self.assertEqual(bad, "Si después del partido nos vemos no serán porque alguien no lo ha advertido.")

    def test_ambiguous_swap_is_dropped(self):
        row = {"sen": "Ella es alta y es lista.", "wrong_sen": "Ella es alta y son lista.",
               "metadata": str({"sent_id": "y", "text": "Ella es alta, es lista y es buena."})}
        self.assertIsInstance(minimal._swap(row), str)


if __name__ == "__main__":
    unittest.main()
