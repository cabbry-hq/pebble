/**
 * Scores the English Candidate engine on real misspellings: how often the fix
 * is the first Candidate, or among the first four (what the pill shows), and
 * how often a correctly spelled word gets a Correction offered anyway.
 *
 *   node --experimental-transform-types --no-warnings bench/spell/score.ts [--split test|dev|all] [--engine old,new]
 *
 * OLD is the engine and word lists at BASELINE (read with `git show`), NEW the
 * working tree. Tune on `--split dev`; report `--split test`.
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadSets } from "./data.ts";
import type { Item } from "./types.ts";

/** The commit this work started from. */
const BASELINE = "c6a7554";
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
/** Inside the repository (git-ignored), so the old engine's own imports (double-metaphone) resolve. */
const OLD_DIR = join(ROOT, "bench/spell/.old");

interface Analyzer {
  analyze(word: string): { misspelled: boolean; candidates: { word: string; kind: string }[] };
}

interface EngineModule {
  WordEngine: new (ranked: string[], known: unknown, options?: object) => Analyzer;
  SortedWordSet: new (text: string) => unknown;
}

/** What building the engine cost: the worker pays this once when it wakes. */
export const startup = { buildMs: 0, heapMb: 0 };

/** Times `build` (reading the lists, then the engine) and the heap it keeps (exact with --expose-gc). */
function measure<T>(build: () => T): T {
  const gc = (globalThis as { gc?: () => void }).gc;
  gc?.();
  const heap0 = process.memoryUsage().heapUsed;
  const t0 = performance.now();
  const made = build();
  startup.buildMs = performance.now() - t0;
  gc?.();
  startup.heapMb = (process.memoryUsage().heapUsed - heap0) / 2 ** 20;
  return made;
}

async function oldEngine(): Promise<Analyzer> {
  mkdirSync(OLD_DIR, { recursive: true });
  const show = (path: string) =>
    execFileSync("git", ["show", `${BASELINE}:${path}`], { cwd: ROOT, maxBuffer: 1 << 26 });
  writeFileSync(join(OLD_DIR, "engine.ts"), show("src/lib/words/engine.ts"));
  const mod = (await import(join(OLD_DIR, "engine.ts"))) as EngineModule;
  const lists = ["ranked", "known"].map((l) => show(`public/words/${l}.txt`));
  return measure(() => {
    const [ranked, known] = lists.map((b) => b.toString("utf8"));
    return new mod.WordEngine(ranked.split("\n"), new mod.SortedWordSet(known));
  });
}

export async function newEngine(): Promise<Analyzer> {
  const mod = (await import("../../../../packages/app/src/lib/words/engine.ts")) as unknown as EngineModule;
  const dir = join(ROOT, "../../packages/app/public/words");
  return measure(() => {
    const [ranked, known, seen] = ["ranked", "known", "seen"].map((l) => readFileSync(join(dir, `${l}.txt`), "utf8"));
    return new mod.WordEngine(ranked.split("\n"), new mod.SortedWordSet(known), { seen: new mod.SortedWordSet(seen) });
  });
}

export interface Score {
  n: number;
  top1: number;
  top4: number;
}

export interface Report {
  /** By set, then kind ("nonword", "split", "all"). */
  sets: Record<string, Record<string, Score>>;
  /** Correct words given a Correction, out of all correct words looked up. */
  falseOffers: { n: number; offered: number };
  /** Milliseconds per misspelled-word lookup. */
  latency: { p50: number; p95: number; max: number };
  misses: { set: string; word: string; gold: string[]; got: string[] }[];
}

/** The rank of the first gold answer among the Candidates, or -1. */
function hit(item: Item, got: string[]): number {
  return got.findIndex((g) => item.gold.includes(g.toLowerCase()));
}

export function score(engine: Analyzer, sets: Record<string, Item[]>, split: string): Report {
  const report: Report = {
    sets: {},
    falseOffers: { n: 0, offered: 0 },
    latency: { p50: 0, p95: 0, max: 0 },
    misses: [],
  };
  const times: number[] = [];
  for (const [name, items] of Object.entries(sets)) {
    const bySet: Record<string, Score> = {};
    for (const item of items) {
      if (split !== "all" && item.split !== split) continue;
      const t0 = performance.now();
      const result = engine.analyze(item.word);
      const ms = performance.now() - t0;
      if (item.kind === "correct") {
        report.falseOffers.n++;
        if (result.candidates.some((c) => c.kind === "correction")) report.falseOffers.offered++;
        continue;
      }
      times.push(ms);
      const got = result.candidates.map((c) => c.word);
      const at = hit(item, got);
      for (const kind of [item.kind, "all"]) {
        const s = (bySet[kind] ??= { n: 0, top1: 0, top4: 0 });
        s.n++;
        if (at === 0) s.top1++;
        if (at >= 0 && at < 4) s.top4++;
      }
      if (at < 0 || at >= 4) report.misses.push({ set: name, word: item.word, gold: item.gold, got: got.slice(0, 4) });
    }
    if (Object.keys(bySet).length) report.sets[name] = bySet;
  }
  times.sort((a, b) => a - b);
  const q = (p: number) => times[Math.min(times.length - 1, Math.floor(p * times.length))] ?? 0;
  report.latency = { p50: q(0.5), p95: q(0.95), max: times.at(-1) ?? 0 };
  return report;
}

const pct = (k: number, n: number) => (n ? `${((100 * k) / n).toFixed(1)}%` : "–");

function table(reports: Record<string, Report>): string {
  const names = Object.keys(reports);
  const first = reports[names[0]];
  const rows = [
    `| set | kind | n | ${names.map((e) => `${e} top-1 | ${e} top-4`).join(" | ")} |`,
    `|---|---|---:|${names.map(() => "---:|---:").join("|")}|`,
  ];
  for (const [set, kinds] of Object.entries(first.sets)) {
    for (const kind of ["nonword", "split", "all"]) {
      if (!kinds[kind] || (kind === "all" && Object.keys(kinds).length === 2)) continue;
      const cells = names.map((e) => {
        const s = reports[e].sets[set][kind];
        return `${pct(s.top1, s.n)} | ${pct(s.top4, s.n)}`;
      });
      rows.push(`| ${set} | ${kind} | ${kinds[kind].n} | ${cells.join(" | ")} |`);
    }
  }
  rows.push("", `| | ${names.join(" | ")} |`, `|---|${names.map(() => "---:").join("|")}|`);
  rows.push(
    `| false offers (correct words given a Correction) | ${names.map((e) => pct(reports[e].falseOffers.offered, reports[e].falseOffers.n)).join(" | ")} |`,
  );
  for (const p of ["p50", "p95", "max"] as const) {
    rows.push(`| latency ${p} (ms) | ${names.map((e) => reports[e].latency[p].toFixed(2)).join(" | ")} |`);
  }
  return rows.join("\n");
}

async function main() {
  const argv = process.argv.slice(2);
  const opt = (name: string, fallback: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : fallback;
  };
  const split = opt("split", "test");
  const which = opt("engine", "old,new").split(",");
  const sets = loadSets();
  const reports: Record<string, Report> = {};
  const starts: string[] = [];
  for (const name of which) {
    const engine = name === "old" ? await oldEngine() : await newEngine();
    // The first lookup builds what the engine builds lazily (the known list's prefix index).
    const t0 = performance.now();
    engine.analyze("becuase");
    const first = performance.now() - t0;
    starts.push(
      `${name}: built in ${startup.buildMs.toFixed(0)} ms, first lookup ${first.toFixed(0)} ms, ` +
        `heap ${startup.heapMb.toFixed(1)} MB (word lists included)`,
    );
    // Warm up the JIT so latency measures steady state, as in a long-lived worker.
    for (const w of ["becuase", "nolij", "recieve", "tommorow", "findout"]) engine.analyze(w);
    reports[name] = score(engine, sets, split);
  }
  console.log(`Split: ${split}\n\n${table(reports)}\n\n${starts.join("\n")}`);
  const missesFile = opt("misses", "");
  if (missesFile) writeFileSync(missesFile, JSON.stringify(reports[which.at(-1)!].misses, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
