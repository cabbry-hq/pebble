import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PORTABLE_KEYS } from "@/lib/backup";
import { setHost } from "@/lib/host";
import { syncNow } from "./engine";
import { device, fakeServer, pro, read } from "./fakes";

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
});
