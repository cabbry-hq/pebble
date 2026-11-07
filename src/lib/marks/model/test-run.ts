import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-web";
import type { RunModel } from "./checker";

/** A model in `public/grammar/<lang>/` run in node, for the tests; `count` sees every run. */
export async function nodeRun(lang: string, count: () => void = () => undefined): Promise<RunModel> {
  ort.env.wasm.numThreads = 1;
  const session = await ort.InferenceSession.create(readFileSync(`public/grammar/${lang}/model.int8.onnx`), {
    executionProviders: ["wasm"],
  });
  return async (ids) => {
    count();
    const n = ids.length;
    const out = await session.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, n]),
      attention_mask: new ort.Tensor("int64", new BigInt64Array(n).fill(1n), [1, n]),
    });
    return out.logits.data as Float32Array;
  };
}
