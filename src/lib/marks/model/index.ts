import * as ort from "onnxruntime-web/wasm";
import { browser } from "#imports";
import type { Mark } from "../types";
import { ModelChecker } from "./checker";
import { EnglishReader, type EnglishLabels } from "./decode";
import { SpanishReader, type SpanishLabels } from "./decode-es";
import { WordPiece } from "./tokenizer";
import { Unigram } from "./unigram";

export { mergeGrammar } from "./checker";

/** The languages Pebble has a grammar model for. */
export type ModelLang = "en" | "es";

/**
 * Pebble's own grammar models, trained by the pipeline in `ml/` (sources and
 * licences in `public/grammar/NOTICE.txt`):
 * - English, 14 MB ELECTRA-small: mixed-up words (their/there, then/than) and
 *   verbs that don't match their subject, which Harper's rules mostly miss.
 *   About 10 ms per sentence.
 * - Spanish, 32 MB Multilingual-MiniLM: mixed-up words (tu/tú, porque/por qué),
 *   missing accents on verbs (llego/llegó), gender and number (los casas) and
 *   verb agreement. Spanish has no Harper, so this is its only grammar check.
 *   About 25 ms per sentence.
 *
 * They run here in the background worker, in onnxruntime-web's WebAssembly
 * build on one thread (a service worker has no SharedArrayBuffer). Each is
 * loaded on the first check that wants it; both share one runtime.
 */
const checkers: Partial<Record<ModelLang, Promise<ModelChecker>>> = {};
let runtime: Promise<void> | null = null;

const get = (file: string) => fetch(browser.runtime.getURL(file as never));

function startRuntime(): Promise<void> {
  runtime ??= get("/ort/ort-wasm-simd-threaded.wasm")
    .then((r) => r.arrayBuffer())
    .then((wasm) => {
      // Handing over the bytes keeps the runtime from looking for its own files
      // (by import.meta.url, which a bundled worker doesn't have) or a worker.
      ort.env.wasm.wasmBinary = wasm;
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.proxy = false;
    })
    .catch((error: unknown) => {
      runtime = null;
      throw error;
    });
  return runtime;
}

async function session(lang: ModelLang): Promise<(ids: number[]) => Promise<Float32Array>> {
  const [, model] = await Promise.all([
    startRuntime(),
    get(`/grammar/${lang}/model.int8.onnx`).then((r) => r.arrayBuffer()),
  ]);
  const s = await ort.InferenceSession.create(new Uint8Array(model), {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
  return async (ids) => {
    const n = ids.length;
    const out = await s.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, n]),
      attention_mask: new ort.Tensor("int64", new BigInt64Array(n).fill(1n), [1, n]),
    });
    return out.logits.data as Float32Array;
  };
}

async function english(): Promise<ModelChecker> {
  const [run, vocab, labels] = await Promise.all([
    session("en"),
    get("/grammar/en/vocab.txt").then((r) => r.text()),
    get("/grammar/en/labels.json").then((r) => r.json() as Promise<EnglishLabels>),
  ]);
  return new ModelChecker(
    new WordPiece(vocab, labels.max_len, labels.do_lower_case),
    new EnglishReader(labels),
    run,
    "en",
  );
}

async function spanish(): Promise<ModelChecker> {
  const [run, vocab, labels] = await Promise.all([
    session("es"),
    get("/grammar/es/vocab.json").then((r) => r.json() as Promise<[string, number][]>),
    get("/grammar/es/labels.json").then((r) => r.json() as Promise<SpanishLabels>),
  ]);
  const sp = labels.special_ids;
  const tok = new Unigram(vocab, { unk: labels.unk_id, bos: sp["<s>"], eos: sp["</s>"] }, labels.max_len);
  return new ModelChecker(tok, new SpanishReader(labels), run, "es");
}

function load(lang: ModelLang): Promise<ModelChecker> {
  checkers[lang] ??= (lang === "en" ? english() : spanish()).catch((error: unknown) => {
    // A failed load (the worker stopping mid-fetch) must not stick.
    delete checkers[lang];
    throw error;
  });
  return checkers[lang];
}

/** The model's grammar Marks for `text` in `lang`. */
export async function modelMarks(text: string, lang: ModelLang): Promise<Mark[]> {
  if (!/\p{L}/u.test(text)) return [];
  return (await load(lang)).marks(text);
}
