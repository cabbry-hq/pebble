import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setHost, type PebbleHost } from "@/lib/host";
import * as settings from "@/lib/storage";
import { startLicense } from "./license";
import { validate } from "./polar";

vi.mock("./polar", async (actual) => ({
  ...(await actual<typeof import("./polar")>()),
  validate: vi.fn<typeof validate>(),
}));

const DAY = 24 * 60 * 60 * 1000;

/** A host whose storage is a map, for the licence alone. */
function memoryHost(): PebbleHost {
  const data = new Map<string, unknown>();
  return {
    kind: "desktop",
    storage: {
      get: async (keys) =>
        Object.fromEntries((keys ?? [...data.keys()]).filter((k) => data.has(k)).map((k) => [k, data.get(k)])),
      set: async (items) => {
        for (const [k, v] of Object.entries(items)) data.set(k, v);
      },
      remove: async (keys) => {
        for (const k of keys) data.delete(k);
      },
      onChanged: () => () => {},
    },
  } as Partial<PebbleHost> as PebbleHost;
}

describe("startLicense", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000_000_000_000 });
    setHost(memoryHost());
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(validate).mockReset();
  });

  it("checks the key again each day it keeps running, so a refund ends Pro", async () => {
    await settings.license.setValue({ paid: true, key: "K", activationId: "a", checkedAt: Date.now() });
    vi.mocked(validate).mockResolvedValue(null);
    const stop = startLicense();
    await vi.advanceTimersByTimeAsync(DAY - 2 * 60 * 60 * 1000);
    expect(validate).not.toHaveBeenCalled();
    expect((await settings.license.getValue()).paid).toBe(true);
    await vi.advanceTimersByTimeAsync(2 * 60 * 60 * 1000);
    expect(validate).toHaveBeenCalledTimes(1);
    expect((await settings.license.getValue()).paid).toBe(false);
    stop();
  });
});
