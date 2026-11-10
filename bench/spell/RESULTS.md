# Spelling results

OLD: the engine at c6a7554. NEW: commit 957cf70 (weights tuned on the dev half). Held-out test half, measured 2026-11-10 in Node 24 on the development laptop. Re-run with `bench/spell/score.ts` (see README.md).

| set       | kind    |    n | old top-1 | old top-4 | new top-1 | new top-4 |
| --------- | ------- | ---: | --------: | --------: | --------: | --------: |
| examples  | nonword |    2 |     50.0% |     50.0% |     50.0% |    100.0% |
| examples  | split   |    3 |      0.0% |      0.0% |    100.0% |    100.0% |
| examples  | all     |    5 |     20.0% |     20.0% |     80.0% |    100.0% |
| qspell    | nonword | 1206 |     34.2% |     44.4% |     34.4% |     46.8% |
| qspell    | split   |  123 |      0.0% |      0.0% |     65.9% |     68.3% |
| qspell    | all     | 1329 |     31.0% |     40.3% |     37.3% |     48.8% |
| wiki-fix  | nonword |  201 |     69.7% |     85.1% |     76.1% |     91.0% |
| wiki-fix  | split   |    3 |      0.0% |      0.0% |     66.7% |    100.0% |
| wiki-fix  | all     |  204 |     68.6% |     83.8% |     76.0% |     91.2% |
| wiki-list | nonword | 2016 |     77.9% |     86.3% |     84.9% |     94.6% |
| wiki-list | split   |   14 |      0.0% |      7.1% |     85.7% |     92.9% |
| wiki-list | all     | 2030 |     77.3% |     85.7% |     84.9% |     94.6% |

|                                                 |   old |   new |
| ----------------------------------------------- | ----: | ----: |
| false offers (correct words given a Correction) | 30.8% | 32.3% |
| latency p50 (ms)                                | 11.08 |  2.55 |
| latency p95 (ms)                                | 18.70 |  3.97 |
| latency max (ms)                                | 38.44 |  7.12 |

old: built in 364 ms, first lookup 39 ms, heap 11.5 MB (word lists included)
new: built in 158 ms, first lookup 35 ms, heap 11.0 MB (word lists included)
