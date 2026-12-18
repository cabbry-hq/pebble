import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setHost } from "@/lib/host";
import { forgetSynced, startSync, syncNow } from "./engine";
import { device, fakeServer, pro, read } from "./fakes";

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

  it("keeps words added on two devices before either heard of the other's (S1)", async () => {
    const a = device("extension", { ...pro, personalWords: ["w"] });
    const b = device("desktop", { ...pro, personalWords: ["w"] });
    for (const d of [a, b]) {
      setHost(d);
      await syncNow();
    }
    await a.storage.set({ personalWords: ["w", "x"] });
    setHost(a);
    await syncNow();
    await b.storage.set({ personalWords: ["w", "y"] });
    setHost(b);
    await syncNow();
    setHost(a);
    await syncNow();
    expect(await read(a, "personalWords")).toEqual(["w", "x", "y"]);
    expect(await read(b, "personalWords")).toEqual(["w", "x", "y"]);
  });

  it("lets a later change win over one made earlier offline (S2)", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(1000);
      const a = device("extension", { ...pro, theme: "light" });
      const b = device("extension", { ...pro, theme: "light" });
      for (const d of [a, b]) {
        setHost(d);
        await syncNow();
      }
      // A is running (its listener notes changes) but offline.
      setHost(a);
      const stop = startSync();
      await syncNow();
      vi.setSystemTime(7000);
      await a.storage.set({ theme: "system" });
      stop();
      for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));

      vi.setSystemTime(8000);
      await b.storage.set({ theme: "dark" });
      setHost(b);
      await syncNow();

      vi.setSystemTime(10_000);
      setHost(a);
      await syncNow();
      expect(await read(a, "theme")).toBe("dark");
      setHost(b);
      await syncNow();
      expect(await read(b, "theme")).toBe("dark");
    } finally {
      vi.useRealTimers();
    }
  });
});
