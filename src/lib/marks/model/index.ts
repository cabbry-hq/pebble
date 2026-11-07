import * as ort from "onnxruntime-web/wasm";
import { browser } from "#imports";
import type { Mark } from "../types";
import { ModelChecker } from "./checker";
import type { ModelLabels } from "./decode";

export { mergeGrammar } from "./checker";

/**
 * Pebble's own grammar model: a 14 MB ELECTRA-small tagger fine-tuned to catch
 * mixed-up words (their/there, then/than) and verbs that don't match their
 * subject, which Harper's rules mostly miss. Trained by the pipeline in
 * `ml/` (sources and licences in `public/grammar/NOTICE.txt`).
 *
 * It runs here in the background worker, in onnxruntime-web's WebAssembly
 * build on one thread (a service worker has no SharedArrayBuffer), about
 * 10 ms per sentence. Loaded on the first check that wants it.
 */
let checker: Promise<ModelChecker> | null = null;

function load(): Promise<ModelChecker> {
  checker ??= (async () => {
    const get = (file: string) => fetch(browser.runtime.getURL(file as never));
    const [wasm, model, vocab, labels] = await Promise.all([
      get("/ort/ort-wasm-simd-threaded.wasm").then((r) => r.arrayBuffer()),
      get("/grammar/model.int8.onnx").then((r) => r.arrayBuffer()),
      get("/grammar/vocab.txt").then((r) => r.text()),
      get("/grammar/labels.json").then((r) => r.json() as Promise<ModelLabels>),
    ]);
    // Handing over the bytes keeps the runtime from looking for its own files
    // (by import.meta.url, which a bundled worker doesn't have) or a worker.
    ort.env.wasm.wasmBinary = wasm;
    ort.env.wasm.numThreads = 1;
    ort.env.wasm.proxy = false;
    const session = await ort.InferenceSession.create(new Uint8Array(model), {
      executionProviders: ["wasm"],
      graphOptimizationLevel: "all",
    });
    return new ModelChecker(vocab, labels, async (ids) => {
      const n = ids.length;
      const out = await session.run({
        input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, n]),
        attention_mask: new ort.Tensor("int64", new BigInt64Array(n).fill(1n), [1, n]),
      });
      return out.logits.data as Float32Array;
    });
  })().catch((error: unknown) => {
    // A failed load (the worker stopping mid-fetch) must not stick.
    checker = null;
    throw error;
  });
  return checker;
}

/** The model's grammar Marks for English `text`. */
export async function modelMarks(text: string): Promise<Mark[]> {
  if (!/\p{L}/u.test(text)) return [];
  return (await load()).marks(text);
}
