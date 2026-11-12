import { getCurrentWindow } from "@tauri-apps/api/window";
import { setHost, type PebbleHost, type StorageChange } from "@/lib/host";
import type { Handlers } from "@/lib/messages";
import { createServices, runRewrite } from "@/lib/services";

/**
 * The shared code's host on desktop. The engines run here, in the Island's
 * window, so a request is a function call, not a message.
 *
 * Milestone 2 keeps settings in memory; milestone 3 moves them to the
 * settings file the Rust side owns, and AI calls to Tauri's HTTP client.
 */
const values = new Map<string, unknown>();
const listeners = new Set<(changes: Record<string, StorageChange>) => void>();

let services: Handlers | null = null;
const handlers = (): Handlers =>
  (services ??= createServices({
    catchRedirect: () => Promise.reject(new Error("ChatGPT sign-in comes with the settings window.")),
    openSettings: () => Promise.resolve(),
    uiLanguage: () => navigator.language,
    detectLanguage: () => Promise.resolve({ isReliable: false, languages: [] }),
  }));

export const desktopHost: PebbleHost = {
  kind: "desktop",
  storage: {
    get(keys) {
      const out: Record<string, unknown> = {};
      for (const key of keys ?? values.keys()) if (values.has(key)) out[key] = structuredClone(values.get(key));
      return Promise.resolve(out);
    },
    set(items) {
      const changes: Record<string, StorageChange> = {};
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: values.get(key), newValue: value };
        values.set(key, structuredClone(value));
      }
      for (const listener of listeners) listener(changes);
      return Promise.resolve();
    },
    remove(keys) {
      const changes: Record<string, StorageChange> = {};
      for (const key of keys) {
        if (!values.has(key)) continue;
        changes[key] = { oldValue: values.get(key) };
        values.delete(key);
      }
      for (const listener of listeners) listener(changes);
      return Promise.resolve();
    },
    onChanged(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  },

  async request(type, args) {
    const handler = handlers()[type] as (a: typeof args) => unknown;
    return (await handler(args)) as never;
  },

  rewrite(req, onEvent) {
    const controller = new AbortController();
    void runRewrite(req, onEvent, controller.signal);
    return () => controller.abort();
  },

  alive: () => true,
  // The words and Harper's wasm are bundled with the window's own files.
  assetUrl: (path) => path,
  openUrl(url) {
    window.open(url, "_blank");
    return Promise.resolve();
  },
  closeWindow: () => getCurrentWindow().close(),
  deviceLabel: () => Promise.resolve("Pebble for Windows"),
};

setHost(desktopHost);
