/**
 * Runs one checker over one set and writes its flags. A child process of cli.ts, so each
 * run has its own copy of the shipping code's module state (one model loaded, its own
 * sentence cache) and the asset paths the shim reads stay fixed for the whole run.
 *
 *   node --experimental-transform-types --import ./bench/node/register.mjs \
 *     bench/run/worker.ts <system.json> <set.jsonl> <out.jsonl>
 */
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import type { Mark } from "@/lib/marks/types";
import type { Flag, Item, Output, System } from "./types";

type Check = (text: string) => Promise<Mark[]>;

async function checker(system: System): Promise<Check> {
  if (system.kind === "harper") {
    const { grammarMarks } = await import("@/lib/marks/grammar");
    return (text) => grammarMarks(text, "us");
  }
  if (system.kind === "model") {
    const { modelMarks } = await import("@/lib/marks/model");
    return (text) => modelMarks(text, system.lang);
  }
  if (system.kind === "module" && system.module) {
    const make = ((await import(system.module)) as { default: (folder?: string) => Promise<Check> }).default;
    return make(system.folder);
  }
  throw new Error(`${system.id}: a ${system.kind} system has nothing to run`);
}

export const toFlag = (m: Mark): Flag => ({
  s: m.start,
  e: m.end,
  t: m.text,
  c: m.candidates.map((c) => c.word),
  ...(m.label ? { l: m.label } : {}),
  ...(m.message ? { m: m.message } : {}),
});

async function main() {
  const [systemFile, setFile, outFile] = process.argv.slice(2);
  if (!systemFile || !setFile || !outFile) throw new Error("usage: worker.ts <system.json> <set.jsonl> <out.jsonl>");
  const system = JSON.parse(readFileSync(systemFile, "utf8")) as System;
  const check = await checker(system);
  const items = readFileSync(setFile, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Item);
  const lines: string[] = [];
  for (const [i, item] of items.entries()) {
    const out: Output = { id: item.id, error: (await check(item.sides.error.text)).map(toFlag) };
    if (item.sides.clean) out.clean = (await check(item.sides.clean.text)).map(toFlag);
    lines.push(JSON.stringify(out));
    if ((i + 1) % 500 === 0) process.stderr.write(`  ${system.id}: ${i + 1}/${items.length}\n`);
  }
  writeFileSync(`${outFile}.part`, `${lines.join("\n")}\n`);
  renameSync(`${outFile}.part`, outFile);
}

await main();
