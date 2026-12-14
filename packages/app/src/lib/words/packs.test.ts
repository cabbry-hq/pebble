import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installPack, loadPack } from "./packs";

/** Cache Storage, in memory. */
function memoryCaches() {
  const stores = new Map<string, Map<string, string>>();
  return {
    async open(name: string) {
      const store = stores.get(name) ?? new Map<string, string>();
      stores.set(name, store);
      return {
        async put(url: string, res: Response) {
          store.set(url, await res.text());
        },
        async match(url: string) {
          const body = store.get(url);
          return body === undefined ? undefined : new Response(body);
        },
        async delete(url: string) {
          return store.delete(url);
        },
      };
    },
  };
}

const FIFTY_K = "hola 900\nque 800\ncasa 700\n";
const FULL = `${FIFTY_K}murciélago 5\nzarzamora 4\n`;
/** How the CDN answers the full list: a status, or a dropped connection (null). */
let full: number | null;
let fullRequests: number;

beforeEach(() => {
  full = 200;
  fullRequests = 0;
  vi.stubGlobal("caches", memoryCaches());
  vi.stubGlobal("fetch", async (url: string) => {
    if (url.endsWith("_50k.txt")) return new Response(FIFTY_K);
    fullRequests++;
    if (full === null) throw new TypeError("Failed to fetch");
    return full === 200 ? new Response(FULL) : new Response("", { status: full });
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const knows = async (word: string) => !(await loadPack("es"))!.analyze(word).misspelled;

describe("Language Packs", () => {
  it("knows the full list's rarer words", async () => {
    await installPack("es");
    expect(await knows("zarzamora")).toBe(true);
  });

  it("gets the full list later when it didn't arrive at install", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    full = null;
    await installPack("es");
    expect(await knows("zarzamora")).toBe(false);

    full = 200;
    const completed = vi.fn<() => void>();
    await loadPack("es", completed);
    expect(fullRequests).toBe(1); // not yet: it failed a moment ago

    vi.setSystemTime(Date.now() + 2 * 60 * 60_000);
    await loadPack("es", completed);
    await vi.waitFor(() => expect(completed).toHaveBeenCalled());
    expect(await knows("zarzamora")).toBe(true);
  });

  it("asks again only rarely when the CDN refuses the full list", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    full = 403;
    await installPack("es");
    expect(await knows("casa")).toBe(true);
    vi.setSystemTime(Date.now() + 2 * 60 * 60_000);
    await loadPack("es");
    expect(fullRequests).toBe(1);
    vi.setSystemTime(Date.now() + 8 * 24 * 60 * 60_000);
    await loadPack("es");
    expect(fullRequests).toBe(2);
  });
});
