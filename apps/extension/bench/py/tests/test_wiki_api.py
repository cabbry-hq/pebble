import unittest

from pebble_bench.wiki import api

PROCESSES = [
    ["/usr/bin/python3", "-m", "pebble_ml.es.talk"],
    ["curl", "-sSf", "-A", "agent", "https://es.wikipedia.org/w/api.php?format=json&action=query"],
    ["python", "-m", "pebble_ml.corpora_v3", "--requests", "1500"],
    ["python", "-m", "pebble_ml.gen_v3", "clean", "--calls", "300"],
    ["python3", "-I", "-m", "pebble_bench.wiki.mine", "--wiki", "en", "--fix", "600"],
    ["uv", "run", "--project", "bench/py", "python", "-I", "-m", "pebble_bench.wiki.mine", "--wiki", "es"],
]


class Fetchers(unittest.TestCase):
    def test_known_jobs_and_wikimedia_urls_count_and_the_benchmark_itself_doesnt(self):
        self.assertEqual(api.fetchers_in(PROCESSES), ["es.wikipedia.org", "pebble_ml.corpora_v3", "pebble_ml.es.talk"])

    def test_a_job_that_doesnt_fetch_is_left_alone(self):
        self.assertEqual(api.fetchers_in([["python", "-m", "pebble_ml.gen", "verify", "--input", "pool.jsonl"]]), [])

    def test_a_prompt_that_quotes_an_address_or_a_job_is_not_a_fetcher(self):
        prompt = "Corrige: «Lo vi en https://en.wikipedia.org/wiki/Tilde y en en.wikipedia.org» (pebble_ml.es.talk)"
        self.assertEqual(api.fetchers_in([["codex", "exec", "-m", "some-model", prompt]]), [])

    def test_this_machine_can_be_read(self):
        self.assertTrue(any("python" in " ".join(args) for args in api._processes()))


if __name__ == "__main__":
    unittest.main()
