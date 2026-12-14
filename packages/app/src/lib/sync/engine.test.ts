import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setHost, type HostStorage, type PebbleHost, type StorageChange } from "@/lib/host";
import { forgetSynced, syncNow } from "./engine";

/** A device: its own stored settings, as the host gives them. */
function device(kind: "extension" | "desktop", initial: Record<string, unknown>): PebbleHost {
  const data = new Map(Object.entries(structuredClone(initial)));
  const listeners = new Set<(changes: Record<string, StorageChange>) => void>();
  const storage: HostStorage = {
    get: async (keys) =>
      Object.fromEntries(
        (keys ?? [...data.keys()]).filter((k) => data.has(k)).map((k) => [k, structuredClone(data.get(k))]),
      ),
    async set(items) {
      const changes: Record<string, StorageChange> = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data.get(k), newValue: v };
        data.set(k, structuredClone(v));
      }
      for (const l of listeners) l(changes);
    },
    async remove(keys) {
      for (const k of keys) data.delete(k);
    },
    onChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { kind, storage } as unknown as PebbleHost;
}

/** Pebble's sync server, in memory: the same rules as apps/sync. */
function fakeServer() {
  const vaults = new Map<string, { version: number; data: string }>();
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const id = (input as string).split("/").pop()!;
    const vault = vaults.get(id);
    const reply = (status: number, body?: unknown) =>
      new Response(body === undefined ? null : JSON.stringify(body), { status });
    if (init?.method === "GET") return vault ? reply(200, vault) : reply(404, { error: "none" });
    if (init?.method === "DELETE") {
      vaults.delete(id);
      return reply(204);
    }
    const { base, data } = JSON.parse(init?.body as string) as { base: number; data: string };
    if ((vault?.version ?? 0) !== base) return vault ? reply(409, vault) : reply(409, { error: "gone" });
    vaults.set(id, { version: base + 1, data });
    return reply(200, { version: base + 1 });
  });
  return { vaults, fetch };
}

const pro = { syncEnabled: true, license: { paid: true, key: "ABCD-1234" } };
const read = async (d: PebbleHost, key: string) => {
  setHost(d);
  return (await d.storage.get([key]))[key];
};

describe("sync between devices", () => {
  let server: ReturnType<typeof fakeServer>;
  beforeEach(() => {
    server = fakeServer();
    vi.stubGlobal("fetch", server.fetch);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("carries words and settings from Chrome to the desktop app and back", async () => {
    const chrome = device("extension", { ...pro, personalWords: ["pebble"], theme: "dark" });
    const desktop = device("desktop", { ...pro, personalWords: ["tauri"], theme: "light" });

    setHost(chrome);
    expect((await syncNow()).error).toBeUndefined();
    setHost(desktop);
    expect((await syncNow()).error).toBeUndefined();
    expect(await read(desktop, "theme")).toBe("dark");
    expect(await read(desktop, "personalWords")).toEqual(["pebble", "tauri"]);

    setHost(chrome);
    await syncNow();
    expect(await read(chrome, "personalWords")).toEqual(["pebble", "tauri"]);

    // A later change on desktop wins on Chrome.
    setHost(desktop);
    await desktop.storage.set({ theme: "system" });
    await syncNow();
    setHost(chrome);
    await syncNow();
    expect(await read(chrome, "theme")).toBe("system");
    // The server only ever held encrypted text.
    for (const v of server.vaults.values()) expect(v.data).not.toContain("pebble");
  });

  it("merges again when another device wrote first", async () => {
    const a = device("extension", { ...pro, theme: "dark" });
    const b = device("extension", { ...pro, markStyle: "dots" });
    setHost(a);
    await syncNow();
    setHost(b);
    await syncNow();
    // a writes between b's read and b's write: b's write is refused, and b reads and merges again.
    setHost(b);
    await b.storage.set({ markStyle: "wavy" });
    const plain = server.fetch.getMockImplementation()!;
    const before = server.fetch.mock.calls.length;
    let raced = 0;
    server.fetch.mockImplementation(async (input, init) => {
      if (init?.method === "PUT" && !raced++) {
        const [id, vault] = [...server.vaults.entries()][0];
        server.vaults.set(id, { ...vault, version: vault.version + 1 });
      }
      return plain(input, init);
    });
    expect((await syncNow()).error).toBeUndefined();
    const puts = server.fetch.mock.calls.slice(before).filter((c) => c[1]?.method === "PUT");
    expect(puts.length).toBeGreaterThanOrEqual(2);
    setHost(a);
    await syncNow();
    expect(await read(a, "markStyle")).toBe("wavy");
  });

  it("does nothing without Pro or with sync off, and forgets on request", async () => {
    const free = device("extension", { syncEnabled: true, license: { paid: false }, theme: "dark" });
    setHost(free);
    await syncNow();
    expect(server.fetch).not.toHaveBeenCalled();

    const paid = device("extension", { ...pro, theme: "dark" });
    setHost(paid);
    await syncNow();
    expect(server.vaults.size).toBe(1);
    await forgetSynced();
    expect(server.vaults.size).toBe(0);
    expect(await read(paid, "syncEnabled")).toBe(false);
  });

  it("says why when the server can't be reached, and keeps the last good time", async () => {
    const d = device("desktop", { ...pro, theme: "dark" });
    setHost(d);
    const ok = await syncNow();
    server.fetch.mockRejectedValueOnce(new TypeError("offline"));
    const failed = await syncNow();
    expect(failed.error).toMatch(/Couldn't reach/);
    expect(failed.at).toBe(ok.at);
  });
});
