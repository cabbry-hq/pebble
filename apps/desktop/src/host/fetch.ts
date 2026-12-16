import { fetch as tauriFetch } from "@tauri-apps/plugin-http";

/**
 * Tauri's client rejects with Rust's own words ("error sending request for url
 * (…)"), a plain string. A browser's fetch rejects a request that never got an
 * answer with a TypeError, and the shared code (the AI SDK, the friendly
 * messages) knows that one: so it gets that, with Rust's words as its cause.
 * A request stopped by its signal keeps its own rejection.
 */
async function fetchThroughRust(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  try {
    return await tauriFetch(input, init);
  } catch (error) {
    if (init?.signal?.aborted || (input instanceof Request && input.signal.aborted)) throw error;
    throw new TypeError("Failed to fetch", { cause: error });
  }
}

/**
 * The shared code fetches with the global `fetch`. In a webview, a request to
 * another site is held to that site's CORS rules, which ChatGPT, OpenRouter and
 * Polar don't open to an app; Tauri's HTTP client, in Rust, isn't. It answers
 * only for the sites `capabilities/island.json` allows. The app's own files
 * (the words, Harper's wasm) and Tauri's own calls still go the webview's way.
 */
export function routeFetchThroughRust(): void {
  const own = globalThis.fetch.bind(globalThis);
  globalThis.fetch = (input, init) => {
    const href = input instanceof Request ? input.url : String(input);
    const url = new URL(href, location.href);
    // Only https: Tauri's own calls into Rust are fetches to http://ipc.localhost,
    // and sending those through the HTTP client (which calls into Rust) would never end.
    return url.protocol === "https:" ? fetchThroughRust(input, init) : own(input, init);
  };
}
