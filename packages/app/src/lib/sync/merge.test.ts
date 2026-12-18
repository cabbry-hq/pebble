import { describe, expect, it } from "vitest";
import { deriveKeys, open, seal } from "./keys";
import { hash, merge, stable, type Contents } from "./merge";

const NOW = 1_000_000;
const style = (id: string, name = id) => ({ id, name, prompt: "p" });

describe("sync keys", () => {
  it("derive the same vault from the same Pro key, however it was pasted", async () => {
    const a = await deriveKeys("ABCD-1234-EF");
    const b = await deriveKeys("  abcd-1234-ef \n");
    const other = await deriveKeys("ABCD-1234-EG");
    expect(a.id).toBe(b.id);
    expect(a.token).toBe(b.token);
    expect(a.id).toMatch(/^[0-9a-f]{64}$/);
    expect(a.id).not.toBe(a.token);
    expect(other.id).not.toBe(a.id);
  });

  it("encrypt so only the same key opens it", async () => {
    const keys = await deriveKeys("ABCD-1234-EF");
    const sealed = await seal(keys, '{"keys":{"theme":{"v":"dark","at":1}}}');
    expect(sealed).not.toContain("dark");
    expect(await open(await deriveKeys("abcd-1234-ef"), sealed)).toContain('"dark"');
    await expect(open(await deriveKeys("OTHER"), sealed)).rejects.toThrow(/operation/i);
    // Two seals of the same text differ (a fresh IV each time).
    expect(await seal(keys, "x")).not.toBe(await seal(keys, "x"));
  });
});

describe("sync merge", () => {
  it("reads the same value the same way, whatever its key order", () => {
    expect(stable({ b: 1, a: [{ d: 2, c: 3 }] })).toBe(stable({ a: [{ c: 3, d: 2 }], b: 1 }));
    expect(hash({ b: 1, a: 2 })).toBe(hash({ a: 2, b: 1 }));
    expect(hash(["a"])).not.toBe(hash(["b"]));
  });

  it("starts the vault from a first device", () => {
    const result = merge({ theme: "dark", personalWords: ["pebble"] }, {}, null, "extension", NOW);
    expect(result.changed).toBe(true);
    expect(result.contents.keys.theme).toEqual({ v: "dark", at: NOW });
    expect(result.apply).toEqual({});
  });

  it("joins a new device's words, Styles and Snippets with the vault's, and takes its other settings", () => {
    const vault: Contents = {
      v: 1,
      keys: {
        theme: { v: "dark", at: 10 },
        personalWords: { v: ["Pebble", "cabbry"], at: 10 },
        styles: { v: [style("default"), style("a")], at: 10 },
        snippets: { v: [{ id: "1", trigger: "addr", text: "home" }], at: 10 },
      },
    };
    const local = {
      theme: "light",
      personalWords: ["pebble", "mine"],
      styles: [style("default", "Mine"), style("b")],
      snippets: [
        { id: "2", trigger: "addr", text: "other" },
        { id: "3", trigger: "sig", text: "Bye" },
      ],
    };
    const result = merge(local, {}, vault, "desktop", NOW);
    expect(result.apply.theme).toBe("dark");
    expect(result.apply.personalWords).toEqual(["Pebble", "cabbry", "mine"]);
    expect((result.apply.styles as { id: string; name: string }[]).map((s) => `${s.id}:${s.name}`)).toEqual([
      "default:default",
      "a:a",
      "b:b",
    ]);
    // Same trigger as the vault's: the vault's wins.
    expect((result.apply.snippets as { id: string }[]).map((s) => s.id)).toEqual(["1", "3"]);
    expect(result.changed).toBe(true);
    expect(result.contents.keys.personalWords.at).toBe(NOW);
    expect(result.contents.keys.theme.at).toBe(10);
  });

  it("takes what's newer elsewhere and sends what's newer here", () => {
    const vault: Contents = { v: 1, keys: { theme: { v: "dark", at: 50 }, markStyle: { v: "dots", at: 5 } } };
    const local = { theme: "light", markStyle: "wavy" };
    const base = { theme: { h: hash("light"), at: 20 }, markStyle: { h: hash("dots"), at: 5 } };
    // markStyle changed here since the last exchange (its hash moved).
    const result = merge(local, base, vault, "extension", NOW);
    expect(result.apply).toEqual({ theme: "dark" });
    expect(result.contents.keys.markStyle).toEqual({ v: "wavy", at: NOW });
    expect(result.changed).toBe(true);
  });

  it("writes nothing when both sides agree", () => {
    const vault: Contents = { v: 1, keys: { theme: { v: "dark", at: 50 } } };
    const result = merge({ theme: "dark" }, { theme: { h: hash("dark"), at: 50 } }, vault, "extension", NOW);
    expect(result).toMatchObject({ apply: {}, changed: false });
  });

  it("keeps sites and apps apart, and keeps what it doesn't know", () => {
    const vault: Contents = {
      v: 1,
      keys: {
        "disabledSites@desktop": { v: ["slack.exe"], at: 10 },
        futureSetting: { v: 42, at: 10 },
      },
    };
    const result = merge({ disabledSites: ["mail.google.com"] }, {}, vault, "extension", NOW);
    expect(result.apply).toEqual({});
    expect(result.contents.keys["disabledSites@extension"]).toEqual({ v: ["mail.google.com"], at: NOW });
    expect(result.contents.keys["disabledSites@desktop"].v).toEqual(["slack.exe"]);
    expect(result.contents.keys.futureSetting.v).toBe(42);
  });

  it("ignores a value from the vault that isn't a valid setting, and leaves it for the Pebble that wrote it", () => {
    const vault: Contents = { v: 1, keys: { theme: { v: "neon", at: 99 } } };
    const result = merge({ theme: "dark" }, { theme: { h: hash("dark"), at: 1 } }, vault, "extension", NOW);
    expect(result.apply).toEqual({});
    expect(result.contents.keys.theme).toEqual({ v: "neon", at: 99 });
    expect(result.changed).toBe(false);
    // Changed here, this device's replaces it, stamped past it.
    const changed = merge({ theme: "light" }, { theme: { h: hash("dark"), at: 1 } }, vault, "extension", 50);
    expect(changed.contents.keys.theme).toEqual({ v: "light", at: 100 });
  });
});
