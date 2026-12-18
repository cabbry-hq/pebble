import { describe, expect, it } from "vitest";
import { hash, merge, type Base, type Contents } from "./merge";

/** This device's record for a value it last agreed with the vault, at `at`. */
const knew = (v: unknown, at: number): Base => ({ h: hash(v), at, v });
const vaultOf = (keys: Contents["keys"]): Contents => ({ v: 1, keys });

describe("sync merge: lists changed on two devices (S1)", () => {
  it("keeps the words each device added", () => {
    // A added x and synced; B added y before it heard.
    const vault = vaultOf({ personalWords: { v: ["w", "x"], at: 8 } });
    const b = merge({ personalWords: ["w", "y"] }, { personalWords: knew(["w"], 1) }, vault, "extension", 10);
    expect(b.apply.personalWords).toEqual(["w", "x", "y"]);
    expect(b.contents.keys.personalWords.v).toEqual(["w", "x", "y"]);
    expect(b.contents.keys.personalWords.at).toBeGreaterThan(8);

    // A, which hasn't changed its list since, takes the joined one.
    const a = merge({ personalWords: ["w", "x"] }, { personalWords: knew(["w", "x"], 8) }, b.contents, "extension", 11);
    expect(a.apply.personalWords).toEqual(["w", "x", "y"]);
    expect(a.changed).toBe(false);
  });

  it("applies each side's removals and additions", () => {
    const vault = vaultOf({ personalWords: { v: ["w", "z", "x"], at: 8 } }); // added x there
    const local = { personalWords: ["w", "y"] }; // removed z, added y here
    const r = merge(local, { personalWords: knew(["w", "z"], 1) }, vault, "desktop", 10);
    expect(r.contents.keys.personalWords.v).toEqual(["w", "x", "y"]);
  });

  it("merges Styles, Snippets and per-site lists by item", () => {
    const style = (id: string, prompt = "p") => ({ id, name: id, prompt });
    const snip = (id: string, trigger: string, text = "t") => ({ id, trigger, text });
    const base = {
      styles: knew([style("default"), style("a")], 1),
      snippets: knew([snip("1", "addr")], 1),
      "disabledSites@extension": knew(["a.com"], 1),
      "siteStyles@extension": knew({ "a.com": "default" }, 1),
    };
    const vault = vaultOf({
      styles: { v: [style("default"), style("a", "edited there"), style("b")], at: 8 },
      snippets: { v: [snip("1", "addr"), snip("2", "sig")], at: 8 },
      "disabledSites@extension": { v: ["a.com", "b.com"], at: 8 },
      "siteStyles@extension": { v: { "a.com": "default", "b.com": "a" }, at: 8 },
    });
    const local = {
      styles: [style("default", "edited here"), style("a"), style("c")],
      // A new Snippet whose trigger the vault already uses stays out, as when joining.
      snippets: [snip("1", "addr", "changed"), snip("3", "home"), snip("4", "sig")],
      disabledSites: ["c.com"],
      siteStyles: { "a.com": "default", "c.com": "default" },
    };
    const r = merge(local, base, vault, "extension", 10);
    const k = r.contents.keys;
    expect(k.styles.v).toEqual([style("default", "edited here"), style("a", "edited there"), style("b"), style("c")]);
    expect(k.snippets.v).toEqual([snip("1", "addr", "changed"), snip("2", "sig"), snip("3", "home")]);
    expect(k["disabledSites@extension"].v).toEqual(["b.com", "c.com"]);
    expect(k["siteStyles@extension"].v).toEqual({ "a.com": "default", "b.com": "a", "c.com": "default" });
  });

  it("joins both lists when the record predates the base value", () => {
    // A record from an older Pebble keeps only a hash: nothing is dropped.
    const vault = vaultOf({ personalWords: { v: ["w", "x"], at: 8 } });
    const old = { personalWords: { h: hash(["w"]), at: 1 } };
    const r = merge({ personalWords: ["w", "y"] }, old, vault, "extension", 10);
    expect(r.contents.keys.personalWords.v).toEqual(["w", "x", "y"]);
    expect(r.base.personalWords.v).toEqual(["w", "x", "y"]);
  });
});

describe("sync merge: when a setting changed (S2)", () => {
  it("stamps a change with when it was made, not when it synced", () => {
    // Changed here at 7 while offline; changed elsewhere at 8; synced at 10.
    const vault = vaultOf({ theme: { v: "dark", at: 8 } });
    const edits = { theme: { h: hash("system"), at: 7 } };
    const r = merge({ theme: "system" }, { theme: knew("light", 1) }, vault, "extension", 10, edits);
    expect(r.apply).toEqual({ theme: "dark" });
    expect(r.changed).toBe(false);
  });

  it("uses the exchange's time when the change wasn't seen", () => {
    const vault = vaultOf({ theme: { v: "dark", at: 8 } });
    const edits = { theme: { h: hash("page"), at: 7 } }; // an earlier change, since changed again
    const r = merge({ theme: "system" }, { theme: knew("light", 1) }, vault, "extension", 10, edits);
    expect(r.contents.keys.theme).toEqual({ v: "system", at: 10 });
  });
});

describe("sync merge: equal times (S4)", () => {
  /** Exchanges between two devices until neither writes, or gives up. */
  function settle(
    devices: { local: Record<string, unknown>; base: Record<string, Base>; now: number }[],
    vault: Contents,
  ) {
    let quiet = 0;
    for (let round = 0; round < 8 && quiet < devices.length; round++) {
      const d = devices[round % devices.length];
      const r = merge(d.local, d.base, vault, "extension", d.now);
      d.local = { ...d.local, ...r.apply };
      d.base = r.base;
      quiet = r.changed ? 0 : quiet + 1;
      if (r.changed) vault = r.contents;
    }
    return { quiet: quiet >= devices.length, vault };
  }

  it("settles two values stamped with the same time", () => {
    // A wrote dark at 8; B changed to system at 8 too.
    const a = { local: { theme: "dark" }, base: { theme: knew("dark", 8) }, now: 8 };
    const b = { local: { theme: "system" }, base: { theme: knew("light", 1) }, now: 8 };
    const { quiet, vault } = settle([b, a], vaultOf({ theme: { v: "dark", at: 8 } }));
    expect(quiet).toBe(true);
    expect(a.local.theme).toBe(b.local.theme);
    expect(vault.keys.theme.v).toBe(a.local.theme);
  });

  it("breaks a tie the same way on both sides", () => {
    const one = merge(
      { theme: "system" },
      { theme: knew("light", 1) },
      vaultOf({ theme: { v: "dark", at: 8 } }),
      "extension",
      8,
    );
    const two = merge(
      { theme: "dark" },
      { theme: knew("light", 1) },
      vaultOf({ theme: { v: "system", at: 8 } }),
      "extension",
      8,
    );
    // Exactly one of them keeps its own value, and stamps it past the tie.
    expect([one.changed, two.changed].filter(Boolean)).toHaveLength(1);
    const winner = one.changed ? one : two;
    expect(Object.values(winner.contents.keys)[0].at).toBeGreaterThan(8);
  });

  it("stamps a first sync's joined list past the vault's, whatever this clock says", () => {
    const vault = vaultOf({ personalWords: { v: ["a"], at: 100 } });
    const behind = merge({ personalWords: ["b"] }, {}, vault, "extension", 50);
    expect(behind.contents.keys.personalWords).toEqual({ v: ["a", "b"], at: 101 });
    const same = merge({ personalWords: ["b"] }, {}, vault, "extension", 100);
    expect(same.contents.keys.personalWords.at).toBe(101);
  });

  it("never stamps a change at or below the time it replaces", () => {
    // This device's clock is behind the one that wrote what it knew.
    const vault = vaultOf({ theme: { v: "dark", at: 500 } });
    const r = merge({ theme: "light" }, { theme: knew("dark", 500) }, vault, "extension", 100);
    expect(r.contents.keys.theme).toEqual({ v: "light", at: 501 });
  });
});

describe("sync merge: a record an older Pebble kept", () => {
  // It stored what it was about to write before the write, which never landed.
  const old = (v: unknown, at: number): Base => ({ h: hash(v), at });

  it("keeps a change whose write never landed, rather than taking the vault's back", () => {
    const vault = vaultOf({ theme: { v: "dark", at: 5 }, personalWords: { v: ["a"], at: 5 } });
    const base = { theme: old("light", 9), personalWords: old(["a", "b"], 9) };
    const local = { theme: "light", personalWords: ["a", "b"] };
    const r = merge(local, base, vault, "extension", 20, {}, true);
    expect(r.apply).toEqual({});
    expect(r.contents.keys.theme.v).toBe("light");
    expect(r.contents.keys.personalWords.v).toEqual(["a", "b"]);
    // This Pebble's own record never runs ahead of the vault: there the vault's is taken.
    const mine = merge(local, base, vault, "extension", 20, {}, false);
    expect(mine.apply).toEqual({ theme: "dark", personalWords: ["a"] });
  });

  it("keeps a removal whose write never landed", () => {
    const vault = vaultOf({ personalWords: { v: ["a", "b"], at: 5 } });
    const r = merge({ personalWords: ["a"] }, { personalWords: old(["a"], 9) }, vault, "extension", 20, {}, true);
    expect(r.apply).toEqual({});
    expect(r.contents.keys.personalWords).toEqual({ v: ["a"], at: 9 });
  });

  it("doesn't count as known a setting the vault hasn't got, should this write not land either", () => {
    const vault = vaultOf({ theme: { v: "dark", at: 5 } });
    const base = { theme: old("dark", 5), personalWords: old(["a"], 9) };
    const r = merge({ theme: "dark", personalWords: ["a"] }, base, vault, "extension", 20, {}, true);
    expect(r.contents.keys.personalWords.v).toEqual(["a"]);
    expect(r.read.personalWords).toBeUndefined();
    // So if another device writes it first, the two join rather than this one's being taken back.
    const there = vaultOf({ ...vault.keys, personalWords: { v: ["b"], at: 6 } });
    const next = merge({ theme: "dark", personalWords: ["a"] }, r.read, there, "extension", 21);
    expect(next.contents.keys.personalWords.v).toEqual(["b", "a"]);
  });

  it("still takes what another device wrote after it", () => {
    const vault = vaultOf({ theme: { v: "dark", at: 12 } });
    const r = merge({ theme: "light" }, { theme: old("light", 9) }, vault, "extension", 20, {}, true);
    expect(r.apply).toEqual({ theme: "dark" });
    expect(r.changed).toBe(false);
  });
});

describe("sync merge: Snippets edited on two devices", () => {
  const snip = (id: string, trigger: string) => ({ id, trigger, text: "t" });

  it("keeps triggers unique when each gives a different Snippet the same one", () => {
    const base = [snip("1", "a"), snip("2", "b")];
    // There, Snippet 2 took /c; here, Snippet 1 did.
    const vault = vaultOf({ snippets: { v: [snip("1", "a"), snip("2", "c")], at: 8 } });
    const r = merge({ snippets: [snip("1", "c"), snip("2", "b")] }, { snippets: knew(base, 5) }, vault, "extension", 9);
    expect(r.contents.keys.snippets.v).toEqual([snip("1", "a"), snip("2", "c")]);
  });

  it("keeps a rename to a trigger freed here", () => {
    const base = [snip("1", "a"), snip("2", "b"), snip("3", "x")];
    // Here 2 became /z, then 1 took /b; there, only 3's text changed.
    const there = [snip("1", "a"), snip("2", "b"), { ...snip("3", "x"), text: "changed" }];
    const vault = vaultOf({ snippets: { v: there, at: 8 } });
    const mine = [snip("1", "b"), snip("2", "z"), snip("3", "x")];
    const r = merge({ snippets: mine }, { snippets: knew(base, 5) }, vault, "extension", 9);
    expect(r.contents.keys.snippets.v).toEqual([snip("1", "b"), snip("2", "z"), there[2]]);
  });

  it("keeps two triggers swapped here", () => {
    const base = [snip("1", "a"), snip("2", "b")];
    const vault = vaultOf({ snippets: { v: [...base, snip("3", "c")], at: 8 } });
    const r = merge({ snippets: [snip("1", "b"), snip("2", "a")] }, { snippets: knew(base, 5) }, vault, "extension", 9);
    expect(r.contents.keys.snippets.v).toEqual([snip("1", "b"), snip("2", "a"), snip("3", "c")]);
  });
});
