import { describe, expect, it } from "vitest";
import { clean } from "@/lib/backup";
import { legacyMerge } from "./legacy";
import { hash, merge, type Base, type Contents, type Edit } from "./merge";

/**
 * Devices running this Pebble and the one already in use (legacy.ts) syncing
 * one vault: random changes, exchanges cut in half by other devices' writes,
 * dropped writes and skewed clocks. However it goes, the vault stays valid
 * and every device settles on it; with only this Pebble, no added word is lost.
 */

const WORDS = ["alpha", "beta", "gamma", "delta", "eps", "zeta", "eta"];
const THEMES = ["light", "dark", "system", "page"];

function random(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Device {
  old: boolean;
  /** When an older Pebble is updated to this one, its record still the old one's until it writes its own. */
  upgradeAt?: number;
  legacy: boolean;
  skew: number;
  local: Record<string, unknown>;
  record: Record<string, Base>;
  edits: Record<string, Edit>;
  /** An exchange that has read and merged, its write not yet sent. */
  pending: { version: number; contents: Contents; base: Record<string, Base> } | null;
}

type Kind = "old" | "new" | "upgrade";

function simulate(seed: number, kinds: Kind[], removals: boolean) {
  const r = random(seed);
  const pick = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)];
  let clock = 1000;
  let vault: { version: number; contents: Contents | null } = { version: 0, contents: null };
  const words = (d: Device) => d.local.personalWords as string[];
  const everWords = new Set<string>();

  const devices: Device[] = kinds.map((kind) => {
    const mine = WORDS.filter(() => r() < 0.3);
    for (const w of mine) everWords.add(w);
    return {
      old: kind !== "new",
      upgradeAt: kind === "upgrade" ? 10 + Math.floor(r() * 20) : undefined,
      legacy: false,
      skew: Math.floor(r() * 7) - 3,
      local: { theme: pick(THEMES), personalWords: mine },
      record: {},
      edits: {},
      pending: null,
    };
  });
  const time = (d: Device) => clock + d.skew;
  const note = (d: Device, changes: Record<string, unknown>) => {
    // This Pebble's listener notes every change, the exchange's own included.
    if (!d.old) for (const [k, v] of Object.entries(changes)) d.edits[k] = { h: hash(v), at: time(d) };
  };

  const change = (d: Device) => {
    const roll = r();
    let changes: Record<string, unknown>;
    if (roll < 0.45) {
      const w = pick(WORDS.filter((x) => !words(d).includes(x)));
      if (!w) return;
      everWords.add(w);
      changes = { personalWords: [...words(d), w] };
    } else if (roll < 0.6 && removals && words(d).length) {
      const w = pick(words(d));
      changes = { personalWords: words(d).filter((x) => x !== w) };
    } else changes = { theme: pick(THEMES) };
    d.local = { ...d.local, ...changes };
    note(d, changes);
  };
  /** The first half of an exchange: read, merge, store here. True when anything moved. */
  const read = (d: Device) => {
    // The old engine keeps its record whole before writing; this one keeps the vault as read.
    const result = d.old
      ? { ...legacyMerge(d.local, d.record, vault.contents, "extension", time(d)), read: undefined }
      : merge(d.local, d.record, vault.contents, "extension", time(d), d.edits, d.legacy);
    if (!d.old) d.legacy = false;
    d.local = { ...d.local, ...result.apply };
    note(d, result.apply);
    d.record = result.changed ? (result.read ?? result.base) : result.base;
    d.pending = result.changed ? { version: vault.version, contents: result.contents, base: result.base } : null;
    return result.changed || Object.keys(result.apply).length > 0;
  };
  /** The second half: the write, unless it's dropped or another device wrote first. */
  const write = (d: Device, dropped = false) => {
    const p = d.pending;
    d.pending = null;
    if (!p || dropped || p.version !== vault.version) return;
    vault = { version: vault.version + 1, contents: structuredClone(p.contents) };
    if (!d.old) d.record = p.base;
  };

  for (let op = 0; op < 40; op++) {
    clock += Math.floor(r() * 3);
    for (const u of devices)
      if (u.old && u.upgradeAt === op) {
        // Updated mid-exchange or not: its write, if any, is the old one's.
        u.old = false;
        u.legacy = true;
      }
    const d = pick(devices);
    const roll = r();
    if (roll < 0.3) change(d);
    else if (roll < 0.65) read(d);
    else write(d, r() < 0.15);
  }
  for (const d of devices) write(d);
  let quiet = false;
  for (let round = 0; round < 30 && !quiet; round++) {
    quiet = true;
    for (const d of devices) {
      clock += 1;
      if (read(d)) quiet = false;
      write(d);
    }
  }
  return { quiet, vault: vault.contents, devices, everWords };
}

const CASES: { kinds: Kind[]; removals: boolean }[] = [
  { kinds: ["new", "new"], removals: false },
  { kinds: ["new", "new", "new"], removals: false },
  { kinds: ["new", "new", "new"], removals: true },
  { kinds: ["old", "new"], removals: true },
  { kinds: ["new", "old", "new"], removals: true },
  { kinds: ["upgrade", "new"], removals: true },
  { kinds: ["upgrade", "upgrade", "new"], removals: true },
];

/** What's wrong after one run, if anything. */
function problems(seed: number, kinds: Kind[], removals: boolean): string[] {
  const { quiet, vault, devices, everWords } = simulate(seed, kinds, removals);
  const out: string[] = [];
  if (!quiet) out.push("never settled");
  for (const [k, entry] of Object.entries(vault?.keys ?? {}))
    if (typeof entry.at !== "number" || !(k in clean({ [k]: entry.v }))) out.push(`invalid ${k}`);
  for (const [i, d] of devices.entries())
    for (const k of ["theme", "personalWords"])
      if (hash(d.local[k]) !== hash(vault?.keys[k]?.v)) out.push(`device ${i} differs on ${k}`);
  const kept = new Set(vault?.keys.personalWords?.v as string[]);
  if (!removals && kinds.every((k) => k === "new")) for (const w of everWords) if (!kept.has(w)) out.push(`lost ${w}`);
  return out.map((p) => `seed ${seed}: ${p}`);
}

describe("sync between this Pebble and older ones", () => {
  for (const { kinds, removals } of CASES)
    it(`settles: ${kinds.join(" + ")}${removals ? ", with removals" : ""}`, () => {
      const found: string[] = [];
      for (let seed = 1; seed <= 400; seed++) found.push(...problems(seed, kinds, removals));
      expect(found).toEqual([]);
    });
});
