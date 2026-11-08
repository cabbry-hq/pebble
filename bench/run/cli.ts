/**
 * Pebble's grammar benchmark: runs every registered checker on every set, then scores.
 *
 *   pnpm bench                       run what isn't cached, score, update history and report
 *   pnpm bench --system es-v1        only these systems (comma-separated ids)
 *   pnpm bench --set wiki-en-fix     only these sets
 *   pnpm bench --jobs 2              checker processes at once (default 2, kept low: the
 *                                    machine trains models too; each run is `nice`d)
 *   pnpm bench list                  the systems and sets it knows
 *
 * Sets come from bench/data/sets.json (built by `pnpm bench:data`), checked against their
 * checksums before anything runs. Runs are cached by system, code and set checksum.
 */
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mergeGrammar } from "@/lib/marks/model/checker";
import type { Mark } from "@/lib/marks/types";
import { SYSTEMS } from "../registry";
import { BENCH, CACHE, ROOT } from "./paths";
import { codeChecksum, resolveSystems } from "./systems";
import type { Flag, Output, SetInfo, System } from "./types";

interface Manifest {
  version: number;
  sets: SetInfo[];
}

function args() {
  const argv = process.argv.slice(2);
  const opt = (name: string) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const list = (name: string) => opt(name)?.split(",").filter(Boolean);
  return {
    command: argv[0] && !argv[0].startsWith("--") ? argv[0] : "run",
    systems: list("system"),
    sets: list("set"),
    jobs: Number(opt("jobs") ?? 2),
    acceptChanged: list("accept-changed") ?? [],
  };
}

function loadSets(): Manifest {
  const file = join(BENCH, "data/sets.json");
  if (!existsSync(file)) throw new Error("No bench/data/sets.json: build the data first (pnpm bench:data).");
  const manifest = JSON.parse(readFileSync(file, "utf8")) as Manifest;
  for (const set of manifest.sets) {
    const path = join(CACHE, set.file);
    if (!existsSync(path)) throw new Error(`${set.id}: ${path} is missing. Rebuild the data (pnpm bench:data).`);
    const sum = createHash("sha256").update(readFileSync(path)).digest("hex");
    if (sum !== set.sha256)
      throw new Error(
        `${set.id}: ${path} doesn't match its checksum. Rebuild it, or bump the benchmark version if the data was meant to change.`,
      );
  }
  return manifest;
}

const outputPath = (version: number, code: string, system: System, set: SetInfo) =>
  join(
    CACHE,
    `v${version}`,
    "runs",
    `${system.id}@${system.checksum.slice(0, 12)}`,
    code.slice(0, 12),
    `${set.id}@${set.sha256.slice(0, 12)}.jsonl`,
  );

function runWorker(system: System, set: SetInfo, out: string): Promise<void> {
  mkdirSync(join(out, ".."), { recursive: true });
  const systemFile = `${out}.system.json`;
  writeFileSync(systemFile, JSON.stringify(system));
  const assets = system.kind === "model" && system.folder ? { [`/grammar/${system.lang}/`]: system.folder } : {};
  const node = [
    process.execPath,
    "--experimental-transform-types",
    "--no-warnings",
    "--import",
    join(BENCH, "node/register.mjs"),
  ];
  const child = spawn(
    "nice",
    ["-n", "10", ...node, join(BENCH, "run/worker.ts"), systemFile, join(CACHE, set.file), out],
    {
      cwd: ROOT,
      env: { ...process.env, PEBBLE_BENCH_ASSETS: JSON.stringify(assets) },
      stdio: ["ignore", "inherit", "inherit"],
    },
  );
  return new Promise((resolve, reject) =>
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`${system.id} on ${set.id} failed (${code})`)),
    ),
  );
}

const fromFlag = (f: Flag): Mark => ({
  start: f.s, end: f.e, text: f.t, kind: "grammar", candidates: f.c.map((word) => ({ word, kind: "grammar" })),
  ...(f.l ? { label: f.l } : {}), ...(f.m ? { message: f.m } : {}),
}); // prettier-ignore
const toFlag = (m: Mark): Flag => ({
  s: m.start, e: m.end, t: m.text, c: m.candidates.map((c) => c.word),
  ...(m.label ? { l: m.label } : {}), ...(m.message ? { m: m.message } : {}),
}); // prettier-ignore

const readOutputs = (path: string) =>
  readFileSync(path, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l) as Output);

/** Harper and a model merged as the extension merges them, from their cached runs. */
function merge(harper: string, model: string, out: string) {
  const a = readOutputs(harper);
  const b = new Map(readOutputs(model).map((o) => [o.id, o]));
  const lines = a.map((h) => {
    const m = b.get(h.id);
    if (!m) throw new Error(`merge: ${h.id} missing from ${model}`);
    const side = (x: Flag[], y: Flag[]) => mergeGrammar(x.map(fromFlag), y.map(fromFlag)).map(toFlag);
    const o: Output = { id: h.id, error: side(h.error, m.error) };
    if (h.clean && m.clean) o.clean = side(h.clean, m.clean);
    return JSON.stringify(o);
  });
  mkdirSync(join(out, ".."), { recursive: true });
  writeFileSync(out, `${lines.join("\n")}\n`);
}

async function pool<T>(tasks: (() => Promise<T>)[], jobs: number): Promise<T[]> {
  const results: T[] = [];
  let next = 0;
  const lane = async () => {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, jobs) }, lane));
  return results;
}

async function main() {
  const a = args();
  const manifest = loadSets();
  const all = resolveSystems(SYSTEMS, a.acceptChanged);
  if (a.command === "list") {
    for (const s of all)
      console.log(
        `${s.id.padEnd(28)} ${s.lang} ${s.kind.padEnd(7)} ${s.checksum.slice(0, 12)}${s.ships ? "  (ships)" : ""}`,
      );
    for (const s of manifest.sets) console.log(`${s.id.padEnd(28)} ${s.lang} ${s.domain.padEnd(12)} ${s.items} items`);
    return;
  }
  const code = codeChecksum();
  // A merged system runs when it's named or all its parts are; naming it runs its parts too.
  const named = (id: string) => !a.systems || a.systems.includes(id);
  const merged = all.filter((s) => s.kind === "merged" && (named(s.id) || (s.parts ?? []).every(named)));
  const needed = new Set([...all.filter((s) => named(s.id)).map((s) => s.id), ...merged.flatMap((s) => s.parts ?? [])]);
  const systems = all.filter((s) => (s.kind === "merged" ? merged.includes(s) : needed.has(s.id)));
  const sets = manifest.sets.filter((s) => !a.sets || a.sets.includes(s.id));
  const runs: { system: System; set: SetInfo; output: string }[] = [];
  const todo: (() => Promise<void>)[] = [];
  for (const system of systems.filter((s) => s.kind !== "merged"))
    for (const set of sets.filter((s) => s.lang === system.lang)) {
      const out = outputPath(manifest.version, code, system, set);
      runs.push({ system, set, output: out });
      if (!existsSync(out))
        todo.push(() => (console.log(`running ${system.id} on ${set.id}`), runWorker(system, set, out)));
    }
  await pool(todo, a.jobs);
  for (const system of systems.filter((s) => s.kind === "merged")) {
    const [h, m] = system.parts!.map((id) => all.find((s) => s.id === id)!);
    for (const set of sets.filter((s) => s.lang === "en")) {
      const out = outputPath(manifest.version, code, system, set);
      if (!existsSync(out))
        merge(outputPath(manifest.version, code, h, set), outputPath(manifest.version, code, m, set), out);
      runs.push({ system, set, output: out });
    }
  }
  const runsFile = join(CACHE, `v${manifest.version}`, "runs.json");
  writeFileSync(runsFile, JSON.stringify({ version: manifest.version, code, systems: all, runs }, null, 1));
  const py = spawn(
    "nice",
    [
      "-n",
      "10",
      "uv",
      "run",
      "--project",
      join(BENCH, "py"),
      "--no-sync",
      "python",
      "-I",
      "-m",
      "pebble_bench.score",
      runsFile,
    ],
    {
      cwd: ROOT,
      stdio: "inherit",
    },
  );
  await new Promise<void>((resolve, reject) =>
    py.on("exit", (c) => (c === 0 ? resolve() : reject(new Error(`scoring failed (${c})`)))),
  );
}

await main();
