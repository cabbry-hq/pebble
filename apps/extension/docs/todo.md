# To do after the v1 beta

Work set aside so v1 can ship: grammar is English only, by Harper, and other
languages get spelling only. Each item here was agreed but not started, or
started and parked.

## 1. Word suggestions with an on-device model (parked experiment)

The goal is to replace or re-rank the word lookup's suggestions with a model that reads
the sentence. The v1 work does the no-model fixes first (a bigger word list for
suggestions, splitting run-together words, keyboard-aware costs, fewer far-off
sound-alikes). This experiment starts from that new score.

### What was decided

- **Scope:** the suggestion pill only. Underlines (which words get flagged) stay as
  they are. English only.
- **Test set first:** today's lookup is the score to beat. A model wins only if it gets
  all four of these:
  - top-1 accuracy at least 10 points higher;
  - the right word in the top 4 at least 90% of the time;
  - no more correct words flagged than today;
  - p95 time at most 100 ms after the pause, on a laptop CPU.
- **Budget:** up to about 300 MB on disk, or Chrome's built-in Gemini Nano.
- **Where it runs:** on its own branch, behind a setting.
- **Approach:**
  - **Main line:** generate then rank. The lookup gives about 10 candidates, and a
    ranker that reads the sentence orders them. Rankers to try: a bigram table first,
    then a small ELECTRA-style model.
  - **Challenger:** a small sentence-correcting (seq2seq) model, benchmarked offline.
  - **Gemini Nano:** for comparison only, never the default.
- **Word endings:** leave them as they are. The only new kind of change is splitting a
  run-together word ("findout" → "find out").
- **Word frequencies:** count them from C4 (ODC-BY).
- **Keyboard layout:** the writer's real layout through `navigator.keyboard.getLayoutMap()`,
  with QWERTY as the fallback.
- **Your own typos:** dev builds keep a local typo log, which never leaves the machine.
- **Test data:** real typos only, with no model-generated ones. The data stays out of git
  and is split into dev and test halves. Run-togethers are filtered by rule.

### Test data and licences

| Source                                                                                                                                                                                                                                                       | Licence         | Use                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------- | ------------------ |
| GitHub Typo Corpus ([repo](https://github.com/mhagiwara/github-typo-corpus); [Wayback copy of the data](http://web.archive.org/web/20260217103607id_/https://github-typo-corpus.s3.amazonaws.com/data/github-typo-corpus.v1.0.0.jsonl.gz)), prose edits only | Per source repo | Internal test only |
| [Webis-QSpell-17](https://zenodo.org/api/records/3570912/files/corpus-webis-qspell-17.zip/content)                                                                                                                                                           | CC BY 4.0       | Test               |
| [WikEd](https://data.statmt.org/romang/wiked/wiked-v1.0.en.tgz)                                                                                                                                                                                              | CC BY-SA        | Test               |
| [Wikipedia's list of common misspellings](https://en.wikipedia.org/w/index.php?title=Wikipedia:Lists_of_common_misspellings/For_machines&action=raw)                                                                                                         | CC BY-SA        | Test, 419 items    |
| [codespell's dictionary](https://raw.githubusercontent.com/codespell-project/codespell/main/codespell_lib/data/dictionary.txt)                                                                                                                               | CC BY-SA        | Test               |
| Wikipedia sentences with no mistake                                                                                                                                                                                                                          | CC BY-SA        | False-flag check   |
| Aalto 136M keystrokes, Birkbeck                                                                                                                                                                                                                              | Non-commercial  | Not usable         |

### What the research found

- [nanochat](https://github.com/karpathy/nanochat) trains a general chat model (about
  561M parameters). It has no browser export, and its tokenizer splits a misspelled
  word into chunks that hide the misspelling. Not a fit.
- [laya](https://github.com/NandhaKishorM/laya) classifies; its README says it doesn't
  generate text. At 150–421M parameters it's too slow on a laptop CPU. Not a fit.
- **Gemini Nano** ([Prompt API](https://developer.chrome.com/docs/extensions/ai/prompt-api)):
  - Extensions can use it in stable Chrome since version 138, from the background worker
    too.
  - It can be made to choose one of the given candidates.
  - Each call takes seconds, and it needs a 4 GB download.
  - It needs a graphics card with more than 4 GB of memory, or 16 GB of RAM, plus
    22 GB of free disk.
  - The separate Proofreader API isn't finished, so don't build on it.
- **Small correction models to benchmark:** `oliverguhr/spelling-correction-english-base`
  and `t5-efficient-tiny-grammar-correction` (both MIT). They can change words nobody
  asked to change.

## 2. Grammar interactions

The rough edges at the end of [grammar-correction.md](grammar-correction.md). They come
up in the grammar round before the v1 beta. Whatever that round doesn't fix lands here.

## 3. Grammar for other languages

- Spanish had its own model (mixed-up words, accents, gender and number, verb
  agreement). Its branch is kept as `archive/spanish-grammar-model`, with a newer run in
  `archive/spanish-luna-medium`.
- Whatever comes next needs to beat the benchmark in `bench/` (`cows-es`,
  `wiki-es-fix`) before it ships.

## 4. Housekeeping

- **Archived branches** (tags): `archive/grammar-student-model`,
  `archive/train-open-vocabulary-gec`, `archive/english-luna-medium`,
  `archive/spanish-grammar-model`, `archive/spanish-luna-medium`. Their reports and
  data notes are copied to `~/.cache/pebble-bench/legacy/`.
- **Disk still in use by the experiments:**
  - `~/.cache/pebble-ml*`: 7.4 GB, including paid teacher outputs. Keep it until we
    decide we're done with them.
  - the uv cache: 3.4 GB, plus 0.67 GB of temporary files;
  - the Hugging Face cache: 0.63 GB.
- **Flaky tests:**
  - `packages/app/src/lib/words/engine.test.ts › is fast enough to run on every keystroke` fails now
    and then on a busy machine.
  - The e2e `modal` step fails most runs: after Esc, focus sometimes doesn't return to
    the Field. Each of the seven dialogs passes most of the time, but some dialog fails in
    6–7 runs out of 8 (two runs sharing the machine). The same holds at `eae8eec`, before
    the Marks fixes.
