/**
 * What a run's flags can depend on, for the keys its cache and history use:
 *
 * - every local file reachable by import from the entry points, followed the way
 *   `bench/node/loader.mjs` resolves them ("@/…" is src/, "#imports" is the shim, a
 *   relative import may leave out ".ts" or "/index.ts"). Type-only imports are skipped:
 *   they never run;
 * - every package those files import, with the packages it depends on, by version;
 * - the Node runtime, with its ICU and Unicode data: `Intl.Segmenter` decides the sentences
 *   a model reads, and Unicode classes decide what counts as a letter.
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { BENCH, ROOT } from "./paths";

const STATIC = /^\s*(?:import|export)\s+(type\s+)?[^;]*?\bfrom\s*["']([^"']+)["']/gm;
const DYNAMIC = /\bimport\s*\(\s*["']([^"']+)["']\s*\)|^\s*import\s+["']([^"']+)["']/gm;

function local(spec: string, from: string): string | undefined {
  let base: string | undefined;
  if (spec === "#imports") base = join(BENCH, "node/shim.ts");
  else if (spec.startsWith("@/")) base = join(ROOT, "src", spec.slice(2));
  else if (spec.startsWith(".")) base = resolve(dirname(from), spec);
  if (!base) return undefined;
  return [base, `${base}.ts`, join(base, "index.ts")].find((p) => existsSync(p) && statSync(p).isFile());
}

/** Local files reachable from `entries` and the packages they import, both sorted. */
export function closure(entries: string[]): { files: string[]; packages: string[] } {
  const files = new Set<string>();
  const packages = new Set<string>();
  const visit = (file: string) => {
    if (files.has(file)) return;
    files.add(file);
    const code = readFileSync(file, "utf8");
    const specs = [
      ...[...code.matchAll(STATIC)].filter((m) => !m[1]).map((m) => m[2]),
      ...[...code.matchAll(DYNAMIC)].map((m) => m[1] ?? m[2]),
    ];
    for (const spec of specs) {
      const found = local(spec, file);
      if (found) visit(found);
      else if (/^(\.|@\/|#)/.test(spec))
        throw new Error(`${file}: can't resolve "${spec}", so no checksum could cover it`);
      else if (!spec.startsWith("node:"))
        packages.add(
          spec
            .split("/")
            .slice(0, spec.startsWith("@") ? 2 : 1)
            .join("/"),
        );
    }
  };
  for (const entry of entries) visit(entry);
  return { files: [...files].sort(), packages: [...packages].sort() };
}

/** `name@version` of each package and of every package it depends on, as installed. */
export function packageVersions(names: string[]): string[] {
  const seen = new Map<string, string>();
  const find = (name: string, from: string): string | undefined => {
    for (let dir = from; ; dir = dirname(dir)) {
      const manifest = join(dir, "node_modules", name, "package.json");
      if (existsSync(manifest)) return dirname(realpathSync(manifest));
      if (dirname(dir) === dir) return undefined;
    }
  };
  const visit = (name: string, from: string) => {
    const dir = find(name, from);
    if (!dir || seen.has(dir)) return;
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
      name: string;
      version: string;
      dependencies?: Record<string, string>;
    };
    seen.set(dir, `${pkg.name}@${pkg.version}`);
    for (const dep of Object.keys(pkg.dependencies ?? {})) visit(dep, dir);
  };
  for (const name of names) visit(name, ROOT);
  return [...new Set(seen.values())].sort();
}

export const runtime = (): string[] => [
  `node@${process.versions.node}`,
  `icu@${process.versions.icu ?? "none"}`,
  `unicode@${process.versions.unicode ?? "none"}`,
];
