/**
 * A host for unit tests under Node: storage in memory (with change events,
 * as a second window would see them), shipped files read from disk, and a
 * `fetch` that reads `file:` URLs. Call `useNodeHost()` before the code under
 * test touches storage or assets.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setHost, type PebbleHost, type StorageChange } from "@/lib/host";

const APP = fileURLToPath(new URL("../../", import.meta.url));

/** Files the apps' builds copy in from elsewhere (see apps/extension/wxt.config.ts). */
const BUILT: Record<string, string> = {
  "/harper/harper.wasm": `${APP}node_modules/harper.js/dist/harper_wasm_bg.wasm`,
};

const networkFetch = globalThis.fetch;
let patched = false;
function readFileUrls() {
  if (patched) return;
  patched = true;
  globalThis.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!url.startsWith("file:")) return networkFetch(input, init);
    const type = url.endsWith(".wasm") ? "application/wasm" : "text/plain";
    return new Response(readFileSync(fileURLToPath(url)), { headers: { "content-type": type } });
  };
}

export interface NodeHost extends PebbleHost {
  /** What storage holds right now. */
  readonly stored: Map<string, unknown>;
}

export function useNodeHost(): NodeHost {
  const h = makeHost();
  setHost(h);
  useNodeHost.current = h;
  return h;
}
/** The host the last `useNodeHost()` set, to share with modules loaded again after `vi.resetModules()`. */
useNodeHost.current = null as NodeHost | null;

function makeHost(): NodeHost {
  readFileUrls();
  const stored = new Map<string, unknown>();
  const listeners = new Set<(changes: Record<string, StorageChange>) => void>();
  const emit = (changes: Record<string, StorageChange>) => {
    for (const l of listeners) l(changes);
  };
  const unavailable = () => Promise.reject(new Error("Not available in unit tests."));
  const h: NodeHost = {
    kind: "extension",
    stored,
    storage: {
      async get(keys) {
        const out: Record<string, unknown> = {};
        for (const k of keys ?? stored.keys()) if (stored.has(k)) out[k] = structuredClone(stored.get(k));
        return out;
      },
      async set(items) {
        const changes: Record<string, StorageChange> = {};
        for (const [k, v] of Object.entries(items)) {
          changes[k] = { oldValue: stored.get(k), newValue: v };
          stored.set(k, structuredClone(v));
        }
        emit(changes);
      },
      async remove(keys) {
        const changes: Record<string, StorageChange> = {};
        for (const k of keys) {
          changes[k] = { oldValue: stored.get(k) };
          stored.delete(k);
        }
        emit(changes);
      },
      onChanged(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    request: unavailable,
    rewrite: () => {
      throw new Error("Not available in unit tests.");
    },
    alive: () => true,
    assetUrl: (path) => pathToFileURL(BUILT[path] ?? `${APP}public${path}`).href,
    openUrl: unavailable,
    closeWindow: unavailable,
    openOnboarding: unavailable,
    deviceLabel: () => Promise.resolve("Pebble unit tests"),
  };
  return h;
}
