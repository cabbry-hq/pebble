import unittest
from collections import Counter

import numpy as np

from pebble_bench.metrics import Table, compare, resamples, t_two_sided


def checkers(rng, groups: int, shift: float, share: float) -> tuple[Table, Table]:
    """Two checkers' recall on the same essays. Each essay has its own hit rate, so its
    sentences hang together; B copies A's verdict on an edit with probability ``share``
    (two versions of one model mostly agree) and otherwise draws its own, ``shift`` higher."""
    a, b = {}, {}
    for g in range(groups):
        n, rate = int(rng.integers(1, 12)), rng.beta(2, 5)
        hit_a = rng.random(n) < rate
        hit_b = np.where(rng.random(n) < share, hit_a, rng.random(n) < rate + shift)
        a[f"g{g}"], b[f"g{g}"] = Counter(det=int(hit_a.sum()), refs=n), Counter(det=int(hit_b.sum()), refs=n)
    return Table(a), Table(b)


def found(groups: int, shift: float, share: float, runs: int) -> float:
    """Share of simulated benchmarks where the comparison calls the change real (p < 0.05)."""
    rng, hits = np.random.default_rng(20261108), 0
    for i in range(runs):
        a, b = checkers(rng, groups, shift, share)
        got = compare(a, b, resamples(a.groups, f"run{i}"), "R")
        hits += got is not None and got["p"] < 0.05 and (got["lo"] > 0 or got["hi"] < 0)
    return hits / runs


class StudentT(unittest.TestCase):
    def test_two_sided_p_matches_the_tables(self):
        for t, df, p in [(12.706, 1, 0.05), (2.145, 14, 0.05), (2.042, 30, 0.05), (1.96, 10**6, 0.05),
                         (2.576, 10**6, 0.01), (1.0, 1, 0.5), (0.0, 5, 1.0)]:
            self.assertAlmostEqual(t_two_sided(t, df), p, places=3, msg=(t, df))

    def test_tiny_p_values_stay_resolvable(self):
        p = t_two_sided(12.0, 200)
        self.assertTrue(0 < p < 1e-20, p)


class Calibration(unittest.TestCase):
    """The comparison is wrong as often as it says, on data shaped like the benchmark's."""

    def test_no_change_is_called_real_about_one_time_in_twenty(self):
        # with eight essays a normal test on the bootstrap SE called 7-8% of these real
        self.assertLess(found(8, 0.0, 0.0, 600), 0.065)
        self.assertLess(found(8, 0.0, 0.8, 300), 0.065)
        self.assertLess(found(60, 0.0, 0.0, 300), 0.075)

    def test_a_ten_point_change_is_found(self):
        self.assertGreater(found(60, 0.10, 0.0, 200), 0.75)


if __name__ == "__main__":
    unittest.main()
