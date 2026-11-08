/**
 * The open-vocabulary grammar-correction tagger (branch t3/train-open-vocabulary-gec) as
 * the benchmark runs it until the extension does, the way its report says it would ship:
 *
 * - its reference decoder, `infer.mjs` with `family`, `labels`, `text` and `tok.mjs`,
 *   copied unchanged from that branch at b490209 (`ml/bench/gec/`), so a checksum covers
 *   exactly the code that ran and later runs don't need that checkout;
 * - int8 weights on the CPU, through onnxruntime-web's WebAssembly build on one thread,
 *   loaded as the extension loads its own model (`src/lib/marks/model/index.ts`);
 * - the thresholds its `labels.json` ships, or the stricter setting its report names
 *   ("set k to about 0.4": every threshold t becomes 1 − k(1 − t), as `gec_eval.py` does);
 * - one sentence at a time, cut as the extension cuts text for its model (`ModelChecker`):
 *   the tagger reads at most 128 pieces, so a whole paragraph would go unread past them.
 *
 * Each edit becomes a Mark over exactly the text it changes, with its replacement as the
 * one candidate; a missing word is a Mark with no width at the gap.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import * as ort from "onnxruntime-web/wasm";
import { browser } from "#imports";
import type { Mark } from "@/lib/marks/types";
import { createCorrector, type GecLabels } from "./infer.mjs";

const json = (folder: string, file: string): unknown => JSON.parse(readFileSync(join(folder, file), "utf8"));

/** Every threshold t as 1 − k(1 − t), rounded to 4 places like the training job. */
export function stricter(thresholds: Record<string, number>, k: number): Record<string, number> {
  return Object.fromEntries(Object.entries(thresholds).map(([f, t]) => [f, Math.round((1 - k * (1 - t)) * 1e4) / 1e4]));
}

export async function gecChecker(folder: string | undefined, k: number): Promise<(text: string) => Promise<Mark[]>> {
  if (!folder) throw new Error("the GEC model needs its artifact folder");
  const wasm = browser.runtime.getURL("/ort/ort-wasm-simd-threaded.wasm" as never);
  ort.env.wasm.wasmBinary = await fetch(wasm).then((r) => r.arrayBuffer());
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  const labels = json(folder, "labels.json") as GecLabels;
  const gec = await createCorrector({
    ort,
    modelBytes: readFileSync(join(folder, "model.int8.onnx")),
    tokenizer: json(folder, "tokenizer.json"),
    labels: k === 1 ? labels : { ...labels, thresholds: stricter(labels.thresholds, k) },
    infl: json(folder, "infl.json"),
    family: json(folder, "family.json"),
  });
  const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });
  return async (text) => {
    const out: Mark[] = [];
    for (const { segment, index } of segmenter.segment(text)) {
      const sentence = segment.trimEnd();
      if (!sentence) continue;
      for (const e of await gec.correct(sentence)) {
        const span = sentence.slice(e.start, e.end);
        const candidates = [{ word: e.replacement, kind: "grammar" as const }];
        out.push({
          start: index + e.start,
          end: index + e.end,
          text: span,
          kind: "grammar",
          candidates,
          label: e.family,
        });
      }
    }
    return out;
  };
}
