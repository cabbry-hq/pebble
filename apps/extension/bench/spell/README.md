# Spelling benchmark

Scores the English Candidate engine (`packages/app/src/lib/words/`) on misspellings people really made:
how often the fix is the first Candidate (top-1) or among the first four, which the pill
shows (top-4), and how often a correctly spelled word gets a Correction anyway (false
offers). Grammar is measured separately, by the benchmark in `bench/`.

```sh
N="node --experimental-transform-types --no-warnings --import ./bench/spell/register.mjs"
$N bench/spell/data.ts                      # download (pinned checksums) and build the sets
$N bench/spell/score.ts                     # OLD vs NEW on the test half
$N bench/spell/score.ts --split dev --engine new --misses /tmp/misses.json
$N bench/spell/tune.ts                      # search WEIGHTS on the dev half
```

Like the grammar benchmark, downloads and built sets stay in `~/.cache/pebble-bench/spell/`.
Only the scripts and the item ids with their split (`items/<set>.tsv`) are committed.

## Sets

| Set         | Source                                                                        | Licence   | Kinds                                                   |
| ----------- | ----------------------------------------------------------------------------- | --------- | ------------------------------------------------------- |
| `qspell`    | Webis-QSpell-17: search queries and the corrections annotators allowed        | CC BY 4.0 | non-word, run-together; unchanged queries: false offers |
| `wiki-fix`  | Wikipedia copy-edits (`~/.cache/pebble-bench/legacy/real_en_gec.jsonl`)       | CC BY-SA  | non-word, run-together                                  |
| `wiki-list` | Wikipedia: Lists of common misspellings/For machines (`typo->fix, other fix`) | CC BY-SA  | non-word, run-together                                  |
| `examples`  | gamet→gamut, findout→find out, matwd→mated, alot→a lot, infront→in front      |           | always reported                                         |

An item is a non-word fix when the typed word isn't in the bundled lists and the fix is one
word, and a run-together fix when the fix is the same letters with a space. Any correction an
annotator allowed counts. Each correct query word is counted once.

## Dev and test halves

A hash of each item's id puts it in `dev` or `test`. Tune only on `dev` (`tune.ts` does this).
Report on `test`. OLD is the engine and word lists at `BASELINE` in `score.ts`, read with
`git show`. NEW is the working tree.

## Reading the numbers

- Latency is per lookup of a misspelled word in one warmed-up Node process, so compare it
  between engines, not with the browser.
- Heap is what building the engine keeps, word lists included. Run with `--expose-gc` for an
  exact figure.
- Queries are full of names and brands, so a third of their unknown words get a false offer
  from either engine. The change between engines is what matters.
