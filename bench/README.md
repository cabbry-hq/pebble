# Grammar benchmark

Measures Pebble's grammar checkers on mistakes people really made and someone really fixed,
for every version of every model, so a new version's change can be told apart from noise.

What it scores is the shipping code: Harper through `src/lib/marks/grammar.ts`, each model
through `src/lib/marks/model`, and each English model merged with Harper by `mergeGrammar`,
exactly as the extension runs them. Where the data comes from, its licences and how each
set was built are in [DATA.md](DATA.md). The latest numbers are in
[RESULTS.md](RESULTS.md), with charts over versions in `report/index.html`.

## Running it

```sh
pnpm bench            # run what isn't cached, score, append to history.jsonl, write the report
pnpm bench list       # the systems and sets it knows
pnpm bench --system es-v1,es-v1-l6 --set cows-es   # some of them (merged systems follow their parts)
pnpm bench --jobs 2   # checker processes at once (default 2; each is `nice`d)
pnpm bench:test       # the scoring code's unit tests
```

The machine also trains models, so the benchmark stays out of their way:

- it runs ONNX on the CPU in one thread per process;
- it starts at most `--jobs` processes, each at `nice 10`;
- its contamination scan uses two processes;
- its Wikipedia miner waits while any training job is reading Wikipedia.

Building the data is a separate step, needed once per benchmark version:

```sh
pnpm bench:mine --wiki en --fix 600 --small 120   # mine Wikipedia corrections (hours: rate-limited)
pnpm bench:mine --wiki es --fix 800 --small 120
pnpm bench:data                                   # fetch the pinned downloads, build every set
```

Everything downloaded or built stays in `~/.cache/pebble-bench/`; nothing from a dataset is
committed. The repository keeps only checksums, item ids, sentence hashes, counts and
scores (`bench/data/`, `history.jsonl`, `RESULTS.md`).

## Adding a model

Add one line to `bench/registry.ts` and run `pnpm bench`:

```ts
{ id: "en-electra-v3", lang: "en", kind: "model", folder: "/path/to/artifacts/electra-v3" },
```

- **`kind: "model"`**: a folder with the files the extension ships in
  `public/grammar/<lang>/` (`model.int8.onnx`, `labels.json`, and `vocab.txt` or
  `vocab.json`). It runs through the shipping model code with its own thresholds. The
  benchmark never tunes them.
- **`kind: "module"`**: a model the extension can't run yet, such as a correction model.
  - `module` names a TypeScript or JavaScript file whose default export takes the folder
    and returns a checker: `(folder) => Promise<(text) => Promise<Mark[]>>`.
  - Each mark is a `Mark` from `src/lib/marks/types.ts`: offsets in UTF-16 units, as
    JavaScript strings index them, and suggestions in `candidates`, best first.
  - Its checksum covers the module's own code (the file and whatever it imports from
    outside the extension's `src/`) and every file in the folder. Code it imports from
    `src/` counts as shipping code instead (see "History and versions").
  - `systems/gec/` is one: the open-vocabulary correction tagger, run through its own
    reference decoder (copied in unchanged) the way its report says it would ship. Its
    two entry points, `shipped.ts` and `strict.ts`, are two systems over one folder.
  - A module's version date is its own file's, so give `date` (UTC, as in
    `bench/models.json`) when the model is older than its adapter.

Some things happen without any extra step:

- Every English model is also scored merged with Harper.
- The version whose files match `public/grammar/<lang>/` is starred as the one that ships.
- On first sight, the version's checksum and date go into `bench/models.json`; commit that
  file with the results.

Give each version its own id and keep old ids listed. If an id's files change, the run
refuses it, because retraining into an old folder would quietly rewrite that version's
history. The model files are copied into the cache, so later re-runs read the same bytes
even after the training folder moves on.

## The sets

Each set has a role, which decides what it is scored on:

| Role       | Sets                                            | What it says                                                                            | Metrics                   |
| ---------- | ----------------------------------------------- | --------------------------------------------------------------------------------------- | ------------------------- |
| headline   | `wiki-en-fix`, `wiki-es-fix`, `cows-es`         | how often a checker is right on real writing, sampled as it comes                       | all                       |
| families   | `wiki-en-small`, `wiki-es-small`                | recall on the error families the models target, which the headline sets hold too few of | family recall, clean side |
| diagnostic | `blimp-en-sva`, `blimp-en-det`, `multiblimp-es` | whether a checker knows a pattern at all (generated pairs)                              | pairs                     |

The generated sets never feed a headline number: their mistakes come from a program, not
a writer.

Every item is one sentence with a mistake and the same sentence corrected:

- **Context.** Each side keeps the sentences around it (a Wikipedia paragraph, or the
  neighbours in an essay), so the checker reads running text and the sentence splitter
  that ships is part of the test. Only flags on the middle sentence count.
- **Group.** Each item belongs to a group: the article, the student, or the generated
  pair. Statistics resample groups, not sentences.
- **Split.** The group also decides the split. 30% of groups are **open**, for reading
  examples while developing. The other 70% are **locked**: every reported number comes
  from them. Don't read locked items, and never tune a threshold on either split.

## What each number means

A **reference edit** is one change the corrector made: ERRANT's edits for English, and
ERRANT's alignment with Pebble's Spanish rules (`classify_es.py`) for Spanish. Each edit has
a **family**:

- `CONF`: a swap inside one of the models' confusion sets.
- `SVA`: verb agreement.
- `ACC`, `ACC:VERB` and `GN`: Spanish accents and gender/number agreement.
- `MORPH` (Spanish): the same stem with another ending (deliciosa/deliciosas,
  habla/hablas) where the tagger couldn't tell agreement from tense. No model claims it.
- Otherwise ERRANT's category: `DET`, `PREP`, `SPELL` and so on.

A flag **detects** an edit when their spans share a character. For a missing word, the
words on either side of the gap count. A flag **corrects** an edit when its first
suggestion, put in its place, gives the corrected text.

| Metric                             | Meaning                                                                                                  |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Precision (strict), `P`            | flags that detect an edit the corrector made, out of all flags on the sentence                           |
| Precision (any reference), `P_any` | the same, counting edits from any corrector; shown where a set has a second (COWS-L2H, one item in five) |
| Recall, `R`                        | reference edits flagged, out of all reference edits                                                      |
| Recall, targeted, `R_target`       | recall over the families the model claims in its `labels.json`                                           |
| Recall, grammar, `R_grammar`       | recall over the grammar families (`taxonomy.json`), leaving out spelling, punctuation and style          |
| F0.5                               | strict precision and recall combined, with precision weighted four times                                 |
| Correct fix, `CP`                  | flags whose first suggestion is the correction, out of all flags                                         |
| False alarms /1k, `FA`             | flags on the corrected sentences, per 1,000 sentences                                                    |
| Undoes fix, `flipback`             | corrected sentences flagged on the very words the corrector changed                                      |
| Pair right                         | generated pairs where the wrong sentence has a flag and the right one has none                           |

A Spanish model's `ACC` family covers verbs only (llego/llegó), so its targeted recall
counts `ACC:VERB` and leaves out other accent fixes (Japon/Japón), which no model claims.
Two versions that claim different families aren't compared on targeted recall: the
change would be in what is counted. Compare their recall per family instead.

On the diagnostic sets, a pair is right when the wrong sentence is flagged and the right
one isn't, wherever the flag lands. This follows BLiMP's own scoring. An agreement mistake
can be fixed at either end ("The women talks" by _woman_ or by _talk_), so asking for the
flag on the word the generator changed would be unfair.

Detection and correction are scored separately. A checker that finds the mistake but
suggests the wrong word gets its detection counted and the correction missed.

### Why strict precision runs low

Correctors fix some mistakes and leave others: a Wikipedia editor fixing a typo may pass
over a wrong article two words on. They also fix an agreement slip at whichever end they
like: an instructor turns "casas muy grande" into "casa muy grande", and a checker that
flags _grande_ instead has found the same mistake without touching the edit. Strict
precision counts every flag the reference doesn't confirm as wrong, so it is a **floor**,
not an estimate. Three things show how far below the truth it sits:

1. `P_any`, against every reference there is.
2. On COWS-L2H, the two instructors' agreement with each other: the precision a careful
   human gets under the same rule.
3. The **hand-audit sheet**, `~/.cache/pebble-bench/v1/audit/sheet.tsv`:
   - It lists a blind sample of unconfirmed locked flags from the headline sets, without
     saying which checker raised them.
   - Mark each `error` (the flag was right), `fine` (a false alarm) or `unsure`, then run
     `pnpm bench` again.
   - Verdicts are kept in `bench/data/audit.json` by a hash, with no text, so one judgement
     serves every version that raises the same flag.
   - The report then gives an estimated precision with an interval, once at least 30
     flags are judged.
   - Each system's estimate counts only its own random sample: its unconfirmed flags in
     an order of their own, judged from the start. A verdict reached through another
     version still counts when the flag comes up in that stretch, but flags many versions
     share are never over-represented in one system's estimate.
   - Only a person fills the sheet. No model judges flags here.

## Telling a real change from noise

- **Intervals.** Every number has a 95% interval from a bootstrap that resamples groups
  2,000 times. A number resting on fewer than 30 reference edits (or flags, for precision)
  is shown as `n<30` instead.
- **Comparisons.** These pairs are compared on the same resamples (a paired bootstrap):
  - consecutive versions in registry order: model to model, module to module, merged to
    merged;
  - each version against what ships: models and modules against the shipping model,
    merged systems against the shipping merged system;
  - each merged system against Harper alone.

  Each comparison covers the set's main metrics (the columns of its table in RESULTS.md),
  plus recall per family (or, on generated pairs, pairs right per paradigm). RESULTS.md
  lists every main-metric comparison and the breakdowns that are real;
  `report/index.html` lists them all. On a generated set the main metrics are still
  diagnostic: they say whether a checker knows a pattern.

- **Real or noise.** A difference counts as **real** only when two things hold:
  - its 95% interval excludes zero;
  - its p-value, after a Holm correction over every comparison in that language, is
    under 0.05.

  The correction runs separately for the main metrics and for the breakdowns. Nothing
  else counts as real.

- **Few groups.** The p-value comes from the bootstrap's standard error. When only a
  handful of essays or articles hold a metric's edits, that error comes out too small,
  and a plain normal test called 8–9% of no-change comparisons real with 8–12 groups.
  So the error is widened by √(G/(G−1)) and the p-value read from Student's t with G−1
  degrees of freedom, where G counts the groups behind the metric. In simulation that
  holds false alarms near 5% and loses about a point of power (`tests/test_metrics.py`).

## History and versions

`bench/history.jsonl` is append-only and committed. It gets one line per system and set,
holding the version's checksum, the benchmark version, the scoring checksum, the shipping
code's checksum, the git commit (marked `+dirty` when `bench/` or `src/lib/marks/` held
uncommitted changes besides the run's own outputs), the date, and every metric of the
locked split with its interval. Speed is never recorded: it depends on what else the
machine is doing.

The benchmark guards its own comparability:

- **Determinism.** Scoring the same combination again must reproduce its line exactly, or
  nothing is written.
- **Checksums.** Each set's checksum is checked before anything runs, and each run is
  checked against the build of the set it is scored on.
- **Run cache.** A run is cached under the version's checksum, the set's and the shipping
  code's. The last covers every file the worker and the merge load (followed import by
  import; type-only imports never run), the extension code a module system loads, every
  package any of them loads (as Node finds it from the importing file) with its
  dependencies, and the Node, ICU and Unicode versions, which decide where sentences
  split. Any change there re-runs every system, so no comparison spans two builds of the
  code. An import that can't be resolved stops the run instead of going unchecked.
- **Version bumps.** The scoring checksum covers the scoring code, `taxonomy.json` and each
  set's checksum and role. If it changes, results are refused under the same
  `BENCH_VERSION` (in `bench/py/pebble_bench/paths.py`). Bump it, rebuild, and every
  listed model re-runs under the new version, so old and new numbers are never mixed in
  one comparison.
- **Contamination.** Before scoring, a tripwire re-reads any training file that is new or
  changed since the build. If training data has taken in benchmark sentences, the report
  carries a warning until the sets are rebuilt under a new version.

## What it can't tell you

- **Wikipedia isn't everyday writing.** Its editors are fluent and the register is
  encyclopaedic. No permissively licensed corpus of casual native writing with
  corrections exists (see DATA.md), so emails and chat messages are not represented.
- **Only the sentences that were fixed, in one-to-three-word edits.**
  - Mining keeps only those edits, so rewrites, long insertions and errors nobody fixed
    are absent.
  - The headline Wikipedia sets come from edits whose summary says they fix something.
    Silent fixes are under-represented.
  - A "fix" can be a clarity or content change (They → DOMBs, a pronoun replaced by
    the name it stood for). No checker could find those, so they pull recall `R` down
    for every system alike. Most land in `OTHER` or plain `VERB`, which `R_grammar`
    leaves out; read `R_grammar` for what a checker catches of grammar.
  - The `small` sets take edits of at most three bytes whatever their summary says. An
    edit that brought a mistake in and was never reverted counts there as a fix, which
    costs a checker that is right some recall and adds false alarms. Reverted edits are
    dropped.
- **Learner Spanish isn't fluent Spanish.** COWS-L2H's writers are university learners
  and heritage speakers. Their instructors also fix style, and their mistakes differ from
  a fluent writer's slips (llego for llegó).
- **Some families are thin.** English confusables (their/there) are rare in real
  corrections. The `small` sets exist to collect more, but a family can still show
  `n<30`; that means "unknown", not "zero".
- **Spanish families come from rules Pebble wrote.** No public Spanish ERRANT exists.
  The open split is there to check the labels by eye.
- **Pretraining is out of reach.**
  - The contamination check covers Pebble's own training data. It can't see what a base
    model (ELECTRA, MiniLM, a future correction model's base) read in pretraining.
  - The Wikipedia revisions date from mid-2021 on, after those base models' corpora were
    collected.
  - A newer base model could have read them. Check its data cut-off before trusting a
    big jump.
  - The same holds for the teacher model that writes training data (gpt-6-luna for the
    versions so far, Haiku 5.5 from 8 November 2026). The tripwire catches a benchmark
    sentence the teacher copies into a training file, but not a close paraphrase of one.
    For the same reason, neither may judge flags here.
- **One English variety.** Harper runs as `grammarMarks(text, "us")`; the other varieties
  the extension offers aren't measured.
- **The spelling layer isn't applied.** The extension drops a grammar mark that covers the
  same words as a spelling mark, and shows the spelling mark. The benchmark scores grammar
  marks alone. On text with many misspellings, learner Spanish above all, plain `R` and
  precision can credit a checker for flags a user would see as spelling marks. `R_grammar`
  and `R_target` leave spelling edits out.
- **The extension around the checker isn't measured.** That includes debouncing, ignored
  words, the user dictionary, the order suggestions appear in beyond the first, and the
  Island itself.

## Files

| Path                                     | What it is                                                                                         |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `registry.ts`, `models.json`             | the systems, and each version's pinned checksum and date                                           |
| `run/`                                   | the TypeScript runner (`cli.ts`), the worker that runs the shipping code, model snapshots          |
| `node/`                                  | the Node loader that lets the shipping code run outside a browser                                  |
| `py/pebble_bench/`                       | fetching, mining (`wiki/`), set building (`sets/`, `build.py`), matching, metrics, scoring, report |
| `data/sources.json`                      | every download, pinned to a commit with its SHA-256                                                |
| `data/sets.json`, `data/build.json`      | the built sets with checksums; what each build dropped and why                                     |
| `data/<set>.items.tsv`                   | where each item came from: ids, revision or essay, sentence hash, no text                          |
| `data/audit.json`                        | hand-audit verdicts, by hash                                                                       |
| `history.jsonl`, `RESULTS.md`, `report/` | every score so far, and the report                                                                 |
