import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PORTABLE_KEYS } from "@/lib/backup";
import { setHost } from "@/lib/host";
import { forgetSynced, syncNow } from "./engine";
import { device, fakeServer, pro, read } from "./fakes";
import { hash } from "./merge";

/** Exchanges that fail halfway, overlap, or meet a change. */
describe("sync exchanges", () => {
  let server: ReturnType<typeof fakeServer>;
  let plain: NonNullable<ReturnType<typeof server.fetch.getMockImplementation>>;
  beforeEach(() => {
    server = fakeServer();
    plain = server.fetch.getMockImplementation()!;
    vi.stubGlobal("fetch", server.fetch);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("still joins after a first sync whose write didn't land (S3)", async () => {
    const a = device("extension", { ...pro, personalWords: ["x"] });
    const b = device("desktop", { ...pro, personalWords: ["y"] });
    // A's first write is dropped on the way.
    server.fetch.mockImplementation(async (input, init) => {
      if (init?.method === "PUT") throw new TypeError("connection dropped");
      return plain(input, init);
    });
    setHost(a);
    expect((await syncNow()).error).toMatch(/Couldn't reach/);
    server.fetch.mockImplementation(plain);

    setHost(b);
    await syncNow();
    setHost(a);
    await syncNow();
    expect(await read(a, "personalWords")).toEqual(["y", "x"]);
    setHost(b);
    await syncNow();
    expect(await read(b, "personalWords")).toEqual(["y", "x"]);
  });

  it("keeps a change an older Pebble's write never sent, once updated", async () => {
    const a = device("extension", { ...pro, personalWords: ["x"] });
    setHost(a);
    await syncNow();
    // As 1.3.2 left it: the record saved before a write that never landed, with no mark.
    const mine = (await read(a, "syncBase")) as { id: string; keys: Record<string, { h: string; at: number }> };
    const at = mine.keys.personalWords.at + 1000;
    await a.storage.set({
      personalWords: ["x", "y"],
      syncBase: { id: mine.id, keys: { ...mine.keys, personalWords: { h: hash(["x", "y"]), at } } },
    });
    await syncNow();
    expect(await read(a, "personalWords")).toEqual(["x", "y"]);
    expect(await read(a, "syncBase")).toMatchObject({ asRead: true });
  });

  it("still joins when another first sync created the vault in between (S3)", async () => {
    const a = device("extension", { ...pro, personalWords: ["x"] });
    const b = device("desktop", { ...pro, personalWords: ["y"] });
    // B's vault, as it will stand once B's first sync lands.
    setHost(b);
    await syncNow();
    const made = [...server.vaults.entries()][0];
    server.vaults.clear();
    // A reads no vault; B's lands before A's write.
    server.fetch.mockImplementation(async (input, init) => {
      if (init?.method === "PUT" && !server.vaults.size) server.vaults.set(...made);
      return plain(input, init);
    });
    setHost(a);
    expect((await syncNow()).error).toBeUndefined();
    expect(await read(a, "personalWords")).toEqual(["y", "x"]);
  });

  it("leaves a setting changed during an exchange for the next one (S5)", async () => {
    // Each step a second apart, so no two changes share a time.
    vi.useFakeTimers({ toFake: ["Date"] });
    let t = 1000;
    const tick = () => vi.setSystemTime((t += 1000));
    tick();
    const a = device("extension", { ...pro, theme: "dark" });
    const b = device("extension", { ...pro, theme: "light" });
    setHost(a);
    await syncNow();
    setHost(b);
    await syncNow(); // b takes dark
    tick();
    setHost(a);
    await a.storage.set({ theme: "system" });
    await syncNow();

    // While B's exchange runs, the writer picks "page" in B's Settings.
    const get = b.storage.get;
    let once = false;
    b.storage.get = async (keys) => {
      const got = await get(keys);
      if (!once && keys?.length === PORTABLE_KEYS.length) {
        once = true;
        await b.storage.set({ theme: "page" });
      }
      return got;
    };
    tick();
    setHost(b);
    await syncNow();
    expect(await read(b, "theme")).toBe("page");
    tick();
    await syncNow();
    setHost(a);
    await syncNow();
    expect(await read(a, "theme")).toBe("page");
    vi.useRealTimers();
  });

  it("forgets after a running exchange, which then writes nothing (S6)", async () => {
    const d = device("extension", { ...pro, theme: "dark" });
    setHost(d);
    await syncNow();
    await d.storage.set({ theme: "light" });

    // The next exchange's read waits until we let it go.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    server.fetch.mockImplementation(async (input, init) => {
      if (init?.method === "GET") await held;
      return plain(input, init);
    });
    const syncing = syncNow();
    await vi.waitFor(() => expect(server.fetch.mock.calls.at(-1)?.[1]?.method).toBe("GET"));
    const forgetting = forgetSynced();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
    release();
    await Promise.all([syncing, forgetting]);

    expect(server.vaults.size).toBe(0);
    expect(await read(d, "syncEnabled")).toBe(false);
    expect(await read(d, "syncBase")).toEqual({ id: "", keys: {} });
    expect(await read(d, "syncState")).toEqual({});
    expect(await read(d, "theme")).toBe("light");
  });

  it("keeps sync on when the synced copy couldn't be deleted, so it can be tried again", async () => {
    const d = device("desktop", { ...pro, theme: "dark" });
    setHost(d);
    await syncNow();
    server.fetch.mockRejectedValueOnce(new TypeError("offline"));
    await expect(forgetSynced()).rejects.toThrow(/Couldn't reach/);
    expect(server.vaults.size).toBe(1);
    expect(await read(d, "syncEnabled")).toBe(true);
  });
});
