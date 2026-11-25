/**
 * The shared code's host for code run under Node by the benchmark: just enough for the
 * grammar checkers to find their files, and a `fetch` that reads `file:` URLs. Also
 * WXT's `#imports` (`browser.runtime.getURL`) for module systems written against it.
 *
 * App paths map to files here. `PEBBLE_BENCH_ASSETS` (JSON, set by the benchmark
 * per run) can point a path or a folder ending in "/" elsewhere.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setHost, type PebbleHost } from "@/lib/host";

const APP = fileURLToPath(new URL("../../../../packages/app/", import.meta.url));

/** Where the extension's build puts files that aren't in `public/` (see wxt.config.ts). */
const BUILT: Record<string, string> = {
  "/harper/harper.wasm": `${APP}node_modules/harper.js/dist/harper_wasm_bg.wasm`,
};
const OVERRIDES: Record<string, string> = JSON.parse(process.env.PEBBLE_BENCH_ASSETS ?? "{}");

export function assetPath(path: string): string {
  if (OVERRIDES[path]) return OVERRIDES[path];
  const folder = Object.keys(OVERRIDES).find((k) => k.endsWith("/") && path.startsWith(k));
  if (folder) return OVERRIDES[folder] + path.slice(folder.length);
  return BUILT[path] ?? `${APP}public${path}`;
}

const networkFetch = globalThis.fetch;
globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  if (!url.startsWith("file:")) return networkFetch(input, init);
  const type = url.endsWith(".wasm") ? "application/wasm" : "application/octet-stream";
  return new Response(readFileSync(fileURLToPath(url)), { headers: { "content-type": type } });
};

const assetUrl = (path: string) => pathToFileURL(assetPath(path)).href;
const unavailable = () => Promise.reject(new Error("Not available in the benchmark."));

const benchHost: PebbleHost = {
  kind: "extension",
  storage: {
    get: () => Promise.resolve({}),
    set: () => Promise.resolve(),
    remove: () => Promise.resolve(),
    onChanged: () => () => {},
  },
  request: unavailable,
  rewrite: () => {
    throw new Error("Not available in the benchmark.");
  },
  alive: () => true,
  assetUrl,
  openUrl: unavailable,
  closeWindow: unavailable,
  openOnboarding: unavailable,
  deviceLabel: () => Promise.resolve("Pebble benchmark"),
};
setHost(benchHost);

export const browser = { runtime: { getURL: assetUrl } };
