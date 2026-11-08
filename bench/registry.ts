/**
 * Every grammar checker the benchmark scores. Adding a trained model is one line: its id,
 * language and folder (the files the extension ships: `model.int8.onnx`, `labels.json` and
 * `vocab.txt` or `vocab.json`). Keep past versions listed: when the benchmark changes,
 * every listed version is scored again so the history stays comparable.
 *
 * Each English model is also scored merged with Harper the way the extension merges them
 * (`mergeGrammar`), and whichever version matches `public/grammar/<lang>/` is marked as
 * the one that ships. A model of a new kind that the extension doesn't run yet can be
 * listed with `module`: a file whose default export takes the folder and returns
 * `(text) => Promise<Mark[]>`.
 */
import { homedir } from "node:os";
import type { SystemSpec } from "./run/types";

const WT = `${homedir()}/.t3/worktrees/dyslexia`;
const EN = `${WT}/t3-160d45bb/ml/artifacts`; // branch t3/grammar-student-model
const ES = `${WT}/t3-e1a8b12c/ml/artifacts/es`; // branch t3/spanish-grammar-model

export const SYSTEMS: SystemSpec[] = [
  { id: "harper", lang: "en", kind: "harper", note: "harper.js as src/lib/marks/grammar.ts configures it (American)" },
  { id: "en-pre-v1", lang: "en", kind: "model", folder: `${EN}/pre-v1` },
  { id: "en-electra-v1", lang: "en", kind: "model", folder: `${EN}/electra-v1` },
  { id: "en-electra-v2", lang: "en", kind: "model", folder: `${EN}/electra-v2` },
  { id: "es-pre-v1", lang: "es", kind: "model", folder: `${ES}/pre-v1` },
  { id: "es-v1", lang: "es", kind: "model", folder: `${ES}/es-v1` },
  { id: "es-v1-l6", lang: "es", kind: "model", folder: `${ES}/es-v1-l6` },
];
