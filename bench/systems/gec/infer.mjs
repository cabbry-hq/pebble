// Reference inference for Pebble's grammar-correction tagger, to port into the extension's
// worker. Pure JS apart from the onnxruntime-web session. Mirrors ml/pebble_ml/gec_predict.py.
//
//   node infer.mjs <artifactDir> <in.jsonl> <out.jsonl>   # {"edits": [...]} per {"text"} row
//
// One pass over a sentence:
//   1. tokens (text.mjs), pieces per token (tok.mjs), logits [1, pieces, labels]
//   2. per token, read at its first piece ([CLS] for "insert before the first token"):
//      the best label other than $KEEP and its softmax probability
//   3. each candidate at or above the lowest threshold is decoded alone, diffed and
//      classified into a family; it stays when p >= thresholds[family]
//   4. the kept labels are decoded together and applied
// Pass two re-reads the sentence only when pass one changed it. The edits returned are
// the diff between the input and the final sentence: {start, end, replacement, family},
// UTF-16 offsets into the input.

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createClassifier } from "./family.mjs";
import { decode, Infl, KEEP } from "./labels.mjs";
import { applyEdits, normalize, textEdits, tokens } from "./text.mjs";
import { encode, loadTokenizer } from "./tok.mjs";

export async function createCorrector({ ort, modelBytes, tokenizer, labels, infl, family }) {
  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: ["wasm"],
    graphOptimizationLevel: "all",
  });
  const tk = loadTokenizer(tokenizer);
  const inf = new Infl(infl);
  const classify = createClassifier(family, inf);
  const L = labels.labels,
    C = L.length;
  const thr = labels.thresholds;
  const thrOf = (f) => thr[f] ?? thr.default ?? 0.5;
  const lo = Math.min(...Object.keys(thr).map(thrOf), thrOf("default"));

  const familyOf = (text, h) => {
    const a = tokens(text);
    return classify(h.srcToks, h.tgtToks, h.i1 > 0 ? a[h.i1 - 1].text : null, h.i2 < a.length ? a[h.i2].text : null);
  };

  async function onePass(text) {
    const toks = tokens(text);
    const { ids, first } = encode(tk, text, toks);
    const n = ids.length;
    const out = await session.run({
      input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, BigInt), [1, n]),
      attention_mask: new ort.Tensor("int64", new BigInt64Array(n).fill(1n), [1, n]),
    });
    const lg = out.logits.data;
    const pos = [0, ...first];
    const cands = [];
    pos.forEach((piece, j) => {
      if (j > 0 && piece === 0) return; // past the piece limit: KEEP
      const row = lg.subarray(piece * C, piece * C + C);
      let mx = -Infinity;
      for (let c = 0; c < C; c++) if (row[c] > mx) mx = row[c];
      let sum = 0,
        best = -1,
        bestE = -1;
      for (let c = 0; c < C; c++) {
        const e = Math.exp(row[c] - mx);
        sum += e;
        if (c > 0 && e > bestE) {
          bestE = e;
          best = c;
        }
      }
      const p = bestE / sum;
      if (p < lo) return;
      const lab = Array.from({ length: toks.length + 1 }, () => null);
      lab[j] = L[best];
      const ed = decode(text, toks, lab, inf);
      if (!ed.length) return;
      const hs = textEdits(text, applyEdits(text, ed));
      if (!hs.length) return;
      cands.push({ j, label: L[best], p, family: familyOf(text, hs[0]) });
    });
    const keep = cands.filter((c) => c.p >= thrOf(c.family));
    if (!keep.length) return text;
    const lab = Array.from({ length: toks.length + 1 }, () => KEEP);
    for (const c of keep) lab[c.j] = c.label;
    return applyEdits(text, decode(text, toks, lab, inf));
  }

  async function correct(input) {
    const src = normalize(input); // same length: offsets hold
    let cur = src;
    for (let pass = 0; pass < (labels.passes ?? 2); pass++) {
      const next = await onePass(cur);
      if (next === cur) break;
      cur = next;
    }
    return textEdits(src, cur).map((h) => ({
      start: h.start,
      end: h.end,
      replacement: h.replacement,
      family: familyOf(src, h),
    }));
  }
  return { correct };
}

export async function loadCorrector(ort, dir, modelFile = "model.int8.onnx") {
  const j = (f) => JSON.parse(readFileSync(`${dir}/${f}`, "utf8"));
  return createCorrector({
    ort,
    modelBytes: readFileSync(`${dir}/${modelFile}`),
    tokenizer: j("tokenizer.json"),
    labels: j("labels.json"),
    infl: j("infl.json"),
    family: j("family.json"),
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir, inPath, outPath] = process.argv.slice(2);
  const ort = await import("onnxruntime-web");
  ort.env.wasm.numThreads = 1;
  const gec = await loadCorrector(ort, dir);
  const rows = readFileSync(inPath, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l));
  const out = [];
  for (const r of rows) out.push(JSON.stringify({ edits: await gec.correct(r.text) }));
  writeFileSync(outPath, out.join("\n") + "\n");
  console.log(`${rows.length} rows -> ${outPath}`);
}
