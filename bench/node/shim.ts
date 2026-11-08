/**
 * WXT's `#imports` for code run under Node by the benchmark: just enough of `browser`
 * for the grammar checkers to find their files, and a `fetch` that reads `file:` URLs.
 *
 * Extension paths map to files here. `PEBBLE_BENCH_ASSETS` (JSON, set by the benchmark
 * per run) can point a path or a folder ending in "/" elsewhere, which is how one run
 * loads `/grammar/en/` from an older model's folder instead of `public/`.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

/** Where the extension's build puts files that aren't in `public/` (see wxt.config.ts). */
const BUILT: Record<string, string> = {
  "/harper/harper.wasm": `${ROOT}node_modules/harper.js/dist/harper_wasm_bg.wasm`,
  "/ort/ort-wasm-simd-threaded.wasm": `${ROOT}node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm`,
};
const OVERRIDES: Record<string, string> = JSON.parse(process.env.PEBBLE_BENCH_ASSETS ?? "{}");

export function assetPath(path: string): string {
  if (OVERRIDES[path]) return OVERRIDES[path];
  const folder = Object.keys(OVERRIDES).find((k) => k.endsWith("/") && path.startsWith(k));
  if (folder) return OVERRIDES[folder] + path.slice(folder.length);
  return BUILT[path] ?? `${ROOT}public${path}`;
}

const networkFetch = globalThis.fetch;
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith("file:")) return networkFetch(input, init);
  const type = url.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
  return new Response(readFileSync(fileURLToPath(url)), { headers: { "content-type": type } });
};

export const browser = {
  runtime: { getURL: (path: string) => pathToFileURL(assetPath(path)).href },
};
