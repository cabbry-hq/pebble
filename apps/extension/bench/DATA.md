# Benchmark data

Where every set comes from, under what licence, why the benchmark may use it, and how it
was built. [README.md](README.md) says how the sets are scored.

## Rules every source follows

- **Evaluation only.** Pebble is a commercial product. Nothing in these sets may reach
  model training or threshold tuning, whatever its licence allows. That covers
  COWS-L2H, which is Apache 2.0 but on Pebble's list of datasets never to train on.
- **Nothing committed.** Downloads, mined revisions and built sets stay in
  `~/.cache/pebble-bench/`. The repository keeps only checksums, item ids, sentence
  hashes, counts and scores.
- **Pinned.** Every download is pinned to a commit, with its SHA-256 recorded in
  `data/sources.json` and checked on every build. Every built set's SHA-256 is in
  `data/sets.json` and checked before every run.
- **Human mistakes only in the headline.** Sets of generated errors are diagnostics and
  never part of a headline number.
- **No model output.** No set contains model-written text, labels, references or
  judgements. Every reference is a person's correction, and the only judge is a person
  filling the hand-audit sheet.
- **Licence decides.** A source whose licence doesn't allow evaluating a commercial
  product is left out, and the table at the end says why.

## The sets in version 1

| Set             | Language | Source                                         | Licence      | Items | Groups          | Role       |
| --------------- | -------- | ---------------------------------------------- | ------------ | ----- | --------------- | ---------- |
| `wiki-en-fix`   | English  | Wikipedia revisions, edits summarised as fixes | CC BY-SA 4.0 | 1,580 | 1,204 articles  | headline   |
| `wiki-en-small` | English  | Wikipedia revisions, edits of ≤ 3 bytes        | CC BY-SA 4.0 | 396   | 361 articles    | families   |
| `wiki-es-fix`   | Spanish  | Wikipedia revisions, edits summarised as fixes | CC BY-SA 4.0 | 1,180 | 841 articles    | headline   |
| `wiki-es-small` | Spanish  | Wikipedia revisions, edits of ≤ 3 bytes        | CC BY-SA 4.0 | 180   | 165 articles    | families   |
| `cows-es`       | Spanish  | COWS-L2H learner essays                        | Apache 2.0   | 4,943 | 315 students    | headline   |
| `blimp-en-sva`  | English  | BLiMP, 6 agreement paradigms                   | CC BY 4.0    | 1,500 | pairs           | diagnostic |
| `blimp-en-det`  | English  | BLiMP, 8 determiner–noun paradigms             | CC BY 4.0    | 2,000 | pairs           | diagnostic |
| `multiblimp-es` | Spanish  | MultiBLiMP 1.0, Spanish                        | CC BY 4.0    | 2,347 | 1,533 sentences | diagnostic |

`data/build.json` records, per set, every item dropped and why. `data/<set>.items.tsv` lists
where each kept item came from.

## Sources used

### Wikipedia revisions (English and Spanish), mined for this benchmark

**Licence.** Wikipedia text is CC BY-SA 4.0
(<https://creativecommons.org/licenses/by-sa/4.0/>):

- It allows any use, commercial included, with attribution.
- Share-alike binds only adaptations that are shared.
- The benchmark shares none: the text stays in the local cache. The committed listings
  name each revision by id, which is the attribution.

**Why mine it ourselves.** No public, permissively licensed set of real corrections to
fluent writing exists for either language (see the table of left-out sources).

- WikEd is the closest. It is 4.1 GB of unchecked English edits from 2014, mined from the
  same source and likelier to sit in training corpora.
- Fresh revisions let the benchmark exclude articles Pebble's models trained on.

**How** (`py/pebble_bench/wiki/`):

1. **Discovery** (`discover.py`). There are two strata, kept apart.
   - **`fix`**: edits whose summary says they fix typos, grammar, spelling or wording (an
     English and a Spanish keyword list). They are read from `list=allrevisions` at
     seeded random moments between July 2021 and September 2026.
   - **`small`**: edits of at most 3 bytes with any summary, from the 29 days of recent
     changes before 7 November 2026 (non-bot only).
   - Both strata drop:
     - bots;
     - tool-assisted edits (AWB, JWB, WPCleaner, Replacer);
     - reverts and edits later reverted;
     - page creations;
     - respellings into a regional variety (ENGVAR, voseo);
     - articles over 80 KB.
2. **Exclusion** (`exclude.py`). Two kinds of article or edit are skipped:
   - **Trained-on articles.** Any article whose title appears anywhere in the training
     caches (`pebble-ml`, `pebble-ml-es`, `pebble-ml-gec`), in their API caches or in
     the GEC job's title lists. 174,788 titles when mining began, 199,159 at its last
     restart.
   - **Earlier real-correction sets.** Any edit those sets (`realfix`) used: they guided
     model choices.

   Training jobs kept adding articles while mining ran, so the build checks every mined
   row against the lists again.

3. **Extraction** (`extract.py`, `text.py`, ported from the ml jobs' `realfix` code):
   - Both revisions' wikitext becomes plain text, and each changed paragraph is compared
     sentence by sentence.
   - Footnotes, citations and maintenance tags (`{{sfn}}`, `{{citation needed}}`) are
     removed. Other templates render words (`{{convert|5|km}}`, `{{siglo|XVI}}`), so
     removing one inside a sentence would leave a hole the writer never left. Such a
     sentence is dropped, and the context stops before it. Between two sentences a
     template is removed; rarely it held words that began the next sentence. On the
     revisions the earlier real-correction sets read, this drops 4.0% of the English
     sentences that pass the sentence test and 2.5% of the Spanish.
   - A pair becomes a row when both sentences pass the training jobs' sentence test and
     the change is one to three words.
   - Rows with numbers, names, case-only or regional respellings are dropped.
   - Each row keeps up to two sentences either side from its paragraph, exactly as
     written.
   - There are at most 3 rows per edit and 6 per article, and a sentence appears once.
4. **Edits** (`classify.py`):
   - English edits come from ERRANT 3.0.2 with spaCy `en_core_web_sm` 3.8.
   - Spanish edits use ERRANT's alignment and merging with Pebble's own classifier
     (`classify_es.py`), since no public Spanish ERRANT exists.
   - Every item's edits must rebuild the corrected sentence exactly, or the item is
     dropped.
5. **Small stratum filter.** It keeps only items with an edit in a grammar family
   (`taxonomy.json`), and is reported per family.

**Requests.** Wikimedia rate-limits API clients
(<https://www.mediawiki.org/wiki/Wikimedia_APIs/Rate_limits>):

- Every benchmark request goes through one machine-wide lock, at least 8 s apart.
- A `429` or `503` holds every benchmark process back for at least five minutes.
- `maxlag=5` defers to a lagging cluster.
- No request starts while another Pebble job is reading Wikipedia.
- The User-Agent names the tool and carries no personal contact details.
- Every response is cached, so a rebuild makes no requests.

**What mining took.** It ran from 7 November to 00:49 on 9 November, stopped twice by
outside restarts that cut nothing (every write goes through a temporary name).

| Wiki | `fix` moments | `small` moments | API answers | Data   | Failed after retries | Refused | Rows  |
| ---- | ------------- | --------------- | ----------- | ------ | -------------------- | ------- | ----- |
| en   | 600           | 120             | 1,205       | 597 MB | 0                    | 0       | 2,307 |
| es   | 800           | 120             | 1,444       | 584 MB | 0                    | 1       | 1,609 |

Rows become candidate items once their edits are classified and rebuild the correction,
and the `small` stratum keeps only grammar families: 1,586, 401, 1,189 and 188 (`en-fix`,
`en-small`, `es-fix`, `es-small`). The build then dropped 28 as seen in training data,
leaving 1,580, 396, 1,180 and 180.

### COWS-L2H: Spanish learner essays

**Source.** The Corpus of Written Spanish of L2 and Heritage Speakers (Davidson et al.,
LREC 2020, <https://aclanthology.org/2020.lrec-1.894.pdf>; corpus 2.0), from
<https://github.com/ucdaviscl/cowsl2h>. It is read at commit `ebb11724f258`, from
`csv/*.csv` inside the archive.

**Licence.** The repository's only licence file is Apache 2.0, whose §2 grants a licence to
"reproduce, prepare Derivative Works of, publicly display, publicly perform, sublicense, and
distribute the Work" with no purpose restriction.

- The README gives no separate data licence.
- Pebble's own instructions list COWS-L2H among the non-commercial datasets never to train
  on. The benchmark honours the stricter reading: evaluation only, never committed, never
  trained on.

**How** (`py/pebble_bench/sets/cows.py`):

1. **Clean-up.** Drop the byte-order mark, turn no-break spaces into spaces and collapse
   repeated spaces.
   - A few essays were saved as Mac Roman and read back as Windows-1252 (`ni–a` for
     `niña`); they are converted back.
   - One essay showed that damage next to real accents, so it couldn't be repaired
     safely and was left out.
2. **Sentence alignment.** Split each paragraph after `.`, `!`, `?` or `…`. Align the
   essay's sentences to the correction's by dynamic programming over one-to-one,
   one-to-two, two-to-one and skipped sentences, scored by word overlap.
3. **Items.** An item is an essay sentence aligned one-to-one with a changed corrected
   sentence, with word overlap ≥ 0.5. Below that the instructor rewrote the sentence
   rather than corrected it (161 sentences).
   - When a second instructor corrected the essay and the sentence aligns there too,
     theirs is a second reference.
   - Context is one sentence either side from the same paragraph.
4. **Sample.** The student is the group, so all of a student's essays share a split.
   Whole essays are taken in a seeded random order until 5,000 items: 377 essays, of
   which 376 kept items.

**Result.** 4,945 items from 376 essays by 315 students; 3,398 locked, from 219 students.

- 1,012 items have a second instructor's correction, 731 of them locked.
- On those 731, the second instructor scores 76.9% strict precision and 67.3% recall
  against the first. That is the ceiling a careful human reaches under the same rules.
- The most common reference families are `GN` (1,139), `PREP` (1,110), `SPELL` (886),
  `DET` (851) and `ACC` (830). Also present: `VERB:FORM` (658), `MORPH` (406), `ACC:VERB`
  (265), `CONF` (247) and `SVA` (216).
- The families are approximate. spaCy's small Spanish model often mislemmatises learner
  words, so before `MORPH` existed about one `SPELL` edit in four was really an agreement
  or tense slip (deliciosa→deliciosas, habla→hablas). `MORPH` now holds those, undecided;
  `GN` and the verb families keep only what the tagger confirms.
- 65 items were dropped as seen in training data. Most are short sentences that also
  appear in a Spanish sentence list or a Gutenberg book in the training caches.

### BLiMP: English minimal pairs

**Source.** Warstadt et al., TACL 2020, <https://github.com/alexwarstadt/blimp> at commit
`3e56b06fcabc`.

**Licence.** "BLiMP is distributed under a CC-BY license" (README), which is CC BY 4.0. It
allows any use with attribution.

**How** (`py/pebble_bench/sets/minimal.py`):

- **Paradigms.** It takes the six subject–verb agreement paradigms (`blimp-en-sva`) and
  the eight determiner–noun agreement paradigms (`blimp-en-det`).
- **Sample.** A seeded sample of 250 pairs from each.
- **Item.** The bad sentence is the error side, the good one the clean side, and the
  paradigm is the label.
- **Contamination.** No sentence was found in training data.

### MultiBLiMP 1.0: Spanish minimal pairs

**Source.** Jumelet et al. 2025, <https://arxiv.org/abs/2504.02768>. The data is
`spa/data.tsv` from <https://huggingface.co/datasets/jumelet/multiblimp> at revision
`de923efa8d24`.

**Licence.** The author's dataset card says CC BY 4.0. The sentences come from Universal
Dependencies treebanks, all permissive:

- Spanish-AnCora, CC BY 4.0: 1,722 items.
- Spanish-GSD, CC BY-SA 4.0: 570 items.
- Spanish-PUD, CC BY-SA 3.0: 56 items.

**How.**

- **One word swapped.** Each pair is a real treebank sentence with one verb or participle
  swapped to the wrong person, number or gender.
- **Original text.** MultiBLiMP's sentences are tokens joined back, so contractions come
  out split (`de el` for `del`), which is a mistake a checker would rightly flag. The
  benchmark makes the same one-word swap in the treebank's original text instead.
  - A pair whose word can't be found once-for-once in the original text is dropped (6).
  - So is a pair listed twice (184).
- **Result.** 2,348 items. The paradigms are subject–verb person (1,149) and number
  (799), and subject–participle gender (200) and number (200).
- **Contamination.** 3 items were dropped as seen in training data.

## Sources left out

Most English grammatical-error sets are licensed for non-commercial use only. Their
licences restrict the purpose ("non-commercial research and educational purposes";
CC BY-NC-SA's "not primarily intended for or directed towards commercial advantage"), and
evaluating a commercial product's models is directed towards its commercial advantage.
So those sets are left out even for local evaluation.

| Source                                       | Licence as stated                                                                                   | Why it's out                                                             |
| -------------------------------------------- | --------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| BEA-2019 W&I+LOCNESS                         | Cambridge and CECL, non-commercial research and education                                           | licence; the test references are hidden anyway                           |
| FCE                                          | Cambridge, non-commercial research and education; no release of derived statistics without approval | licence                                                                  |
| Write & Improve 2024 (MultiGEC-2025 English) | Cambridge, non-commercial, academic sign-up                                                         | licence                                                                  |
| JFLEG                                        | CC BY-NC-SA 4.0                                                                                     | licence; fluency rewrites suit an underline checker poorly               |
| CWEB                                         | CC BY-NC-SA 4.0                                                                                     | licence                                                                  |
| AESW                                         | CC BY-NC-SA 4.0                                                                                     | licence                                                                  |
| Lang-8 (NAIST)                               | research and education only; commercial use via Lang-8                                              | licence                                                                  |
| cLang-8                                      | CC BY-NC-SA 4.0                                                                                     | licence; model-made corrections                                          |
| NUCLE                                        | NUS non-commercial research/trial                                                                   | training data, not a test set                                            |
| EFCAMDAT                                     | academic researchers only                                                                           | licence                                                                  |
| CoNLL-2014 test (and 10 references)          | none: "distributed freely" and a copyright line                                                     | no grant of use; same NUS essays as NUCLE                                |
| GMEG                                         | no data licence (wiki part); FCE and Yahoo parts non-commercial or research-only                    | no grant of use                                                          |
| WikEd                                        | CC BY-SA 3.0                                                                                        | 4.1 GB, unchecked, from 2014; fresh mining covers it with exclusions     |
| GitHub Typo Corpus                           | per-repository permissive                                                                           | download gone (404)                                                      |
| TETRA                                        | CC BY 4.0 (README) or MIT (metadata)                                                                | 64 academic papers revised whole by editors; licences disagree; poor fit |
| Birkbeck spelling corpora                    | none stated                                                                                         | single-word misspellings, not grammar                                    |
| C4_200M (and its Spanish part)               | CC BY 4.0 edits                                                                                     | synthetic, and already training data                                     |
| MultiGEC-2025, OmniGEC                       | per corpus                                                                                          | no Spanish; the English part is Write & Improve                          |
| EsCoLA                                       | CC BY 4.0, or CC BY-NC-SA on one card                                                               | acceptability labels, not corrections; test set private                  |
| CEDEL2                                       | CC BY-NC-ND 3.0 ES                                                                                  | licence; no corrections                                                  |
| CAES                                         | none stated                                                                                         | search interface only; no corrections                                    |
| SPLLOC (TalkBank)                            | CC BY-NC-SA                                                                                         | licence; spoken; no corrections                                          |
| WikiAtomicEdits (Spanish)                    | CC BY-SA 4.0                                                                                        | download gone (403); insertions and deletions only                       |
| LINDAT diacritics corpus                     | CC BY-NC-SA 4.0                                                                                     | licence; every accent stripped, not real slips                           |

These licences were read at their primary sources (READMEs, LICENSE files, dataset
cards, papers) on 7–8 November 2026. Recheck a licence before adding a set.

## Contamination check

Every built item's error sentence and corrected sentence are checked against all text in
the three training caches and in each model job's checkout
(`py/pebble_bench/contamination.py`):

- **What is read.** Corpora, teacher output, mined rows and prepared data in the caches.
  From every worktree's `ml/` folder: the job's real-correction sets, reports and code,
  since those hold sentences its developers looked at while choosing a model. Checkpoints,
  models, logs, predictions and installed packages are skipped.
- **Version 1.** 11,615 files, 2.84 billion characters, read on 9 November after mining
  ended. 99 items were dropped, 67 of them COWS sentences.

A sentence counts as seen in two cases:

- its normalised form (NFKC, casefolded, words only) equals a training sentence, line or
  field, however short;
- it shares a run of 13 words with any training text.

An item with a seen sentence is dropped. `data/build.json` records each set's check: the
date, the files and characters read, the sentences seen and the items dropped.

Before every scoring run, a tripwire re-reads training files that are new or changed since
the build. If benchmark sentences have since entered training data, the report says so.

### Overlap per model

The same tests, run against each newer model's own training rows, its Wikipedia fetch,
and whether any mined benchmark row came from an article it trained on. Every hit below
was already dropped by the build; none is in a built set.

| Training data                                                               | Articles | Hits                                                                                                                                   | Mined rows from its articles |
| --------------------------------------------------------------------------- | -------: | -------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------: |
| en-electra-v3 (`train_v3`, `dev_v3`)                                        |   44,162 | none                                                                                                                                   |                            0 |
| English fetch of 8 Nov (601 `wiki_api_v3` pages from 1500, `human3b_train`) |   12,014 | 3 wiki-en-fix: one same sentence ("It received negative reviews from critics."), two sharing 13 words (an NFL draft sentence)          |                            0 |
| en-gec (`gec_train`, `gec_dev`)                                             |  156,426 | 1 cows-es ("--Eh?!")                                                                                                                   |                            0 |
| es-v2 (`pebble-ml-es/data/train`, `dev`)                                    |    8,000 | 12 cows-es, all short ("Hola!", "Gracias!", "Esta bien.", "El agua está frío."); 1 multiblimp-es sharing 13 words with a training line |                            0 |

The es-v2 worktree has no `ml/data`; its `paths.py` puts that data in
`~/.cache/pebble-ml-es/data`, which the scan reads along with the worktree's `ml/` folder.
Of the 99 drops, 7 came from the raw Spanish talk-page corpus (6 COWS, 1 MultiBLiMP).

## An incident while building

On 8 November at about 05:47, the Wikipedia miners briefly ran alongside the
English training job's Wikipedia fetch (`pebble_ml.corpora_v3`). Wikimedia counts its
limit per machine, so the two together went over it. The training job's log shows 7 failed
requests in the stretch that covers those minutes, and none before or since. It skips a
failed request, so its corpus most likely holds about 140 fewer articles of roughly
30,000.

The miners were stopped at once. Since then the benchmark waits whenever any Pebble job
reads Wikipedia, and backs off for five minutes on any refusal.

At 09:45 the same day the miners made one request each while the Spanish training job's
talk-page fetch (`pebble_ml.es.talk`) was running. It wasn't on their list of jobs to wait
for, and both requests were refused. That job was already reaching the limit on its own: it
fetches pages in bursts of 10, waits out the refusals that follow, and after most bursts
gives up on one page: 90 of its first 1,600 or so, about one in eighteen. In the minute of the overlap it fetched 7 pages instead of 10, the
only short burst in its first 45 minutes, then gave up on one page as usual. So the two
requests delayed it by three pages, about 20 seconds, and cost it at most one page. The
miners were stopped, the job was added to the list, and any program called with a
Wikimedia address as an argument (curl and the like) now counts as a fetcher too. Only a
whole argument counts: a teacher call whose prompt quotes an address is not a fetcher.
The talk-page job has since changed its pacing to one request every 6 seconds, and it now
waits as long as the server's `Retry-After` asks, never less than a minute. After that it
lost pages only to a network outage (`HTTP 000`, no refusals), and its last run finished
with every page fetched.

On 8 November at about 21:25 another session on this machine downloaded a few images
from Wikimedia Commons with `curl`. The miners counted it as a fetcher and waited until it
ended. Between 21:21 and 21:33 the Spanish miner got its only refusal (`429`), held off for
five minutes and carried on; nothing was lost.
