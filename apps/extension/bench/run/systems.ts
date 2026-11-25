/**
 * Turns the registry into runnable systems: canonical checksums, a snapshot of each
 * module's folder in the cache, and the date each version was first seen.
 *
 * `bench/models.json` (committed) remembers each id's checksum. A folder whose files
 * changed under the same id is refused: retraining into an old folder would otherwise
 * rewrite that version's history without anyone noticing.
 */
import { createHash } from "node:crypto";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { APP, BENCH, CACHE, REPO } from "./paths";
import { closure, packageVersions, runtime } from "./sources";
import type { System, SystemSpec } from "./types";

const MODELS_JSON = join(BENCH, "models.json");

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** Every file under a folder, in a stable order. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)]));
}

const SRC = join(APP, "src/");

/**
 * A module system's checksum: its own code (the module and every file it imports from
 * outside the shared packages/app/src/, which the code checksum covers) and every file in its
 * folder, byte for byte. Files are named by their path from the module, so a module checks
 * the same wherever it is kept.
 */
export function moduleChecksum(module: string, folder?: string): string {
  const own = closure([module]).files.filter((f) => !f.startsWith(SRC));
  const parts = own.map((f) => `${f === module ? "module" : relative(dirname(module), f)}:${sha256(readFileSync(f))}`);
  if (folder) for (const f of filesUnder(folder)) parts.push(`${f.slice(folder.length)}:${sha256(readFileSync(f))}`);
  return sha256(parts.join("\n"));
}

const packageVersion = (name: string) =>
  (JSON.parse(readFileSync(join(APP, "node_modules", name, "package.json"), "utf8")) as { version: string }).version;

/**
 * What decides every system's output besides its own version (`sources.ts`): the code the
 * worker loads, the extension's code the registered modules load (their own
 * code is in their checksum), the packages all of them load, and the runtime.
 */
export function codeChecksum(modules: string[] = []): string {
  const entries = ["run/worker.ts", "node/register.mjs", "node/loader.mjs", "node/shim.ts"];
  const runner = closure(entries.map((f) => join(BENCH, f)));
  const used = closure(modules);
  const files = [...new Set([...runner.files, ...used.files.filter((f) => f.startsWith(SRC))])].sort();
  const packages = { ...runner.packages };
  for (const [name, dirs] of Object.entries(used.packages)) packages[name] = [...(packages[name] ?? []), ...dirs];
  const parts = files.map((f) => `${relative(REPO, f)}:${sha256(readFileSync(f))}`);
  return sha256([...parts, ...packageVersions(packages), ...runtime()].join("\n"));
}

interface Known {
  checksum: string;
  date: string;
}

const snapshotted = (checksum: string) => existsSync(join(CACHE, "models", checksum.slice(0, 16), ".complete"));

function snapshot(folder: string, checksum: string): string {
  const dest = join(CACHE, "models", checksum.slice(0, 16));
  const done = join(dest, ".complete");
  if (!existsSync(done)) {
    mkdirSync(dest, { recursive: true });
    cpSync(folder, dest, { recursive: true });
    writeFileSync(done, checksum);
  }
  return `${dest}/`;
}

export function resolveSystems(specs: SystemSpec[], acceptChanged: string[] = []): System[] {
  const known = (existsSync(MODELS_JSON) ? JSON.parse(readFileSync(MODELS_JSON, "utf8")) : {}) as Record<string, Known>;
  const harper = `harper.js@${packageVersion("harper.js")}`;
  const systems: System[] = [];
  for (const spec of specs) {
    if (spec.kind === "harper") {
      systems.push({
        id: spec.id,
        lang: spec.lang,
        kind: "harper",
        checksum: sha256(harper),
        date: "",
        ships: true,
        note: spec.note,
      });
      continue;
    }
    const before = known[spec.id];
    if (!(spec.module && existsSync(spec.module))) throw new Error(`${spec.id}: module ${spec.module} not found`);
    let checksum: string;
    let folder: string | undefined;
    if (!spec.folder || existsSync(spec.folder)) {
      checksum = moduleChecksum(spec.module, spec.folder);
      if (before && before.checksum !== checksum && !acceptChanged.includes(spec.id))
        throw new Error(
          `${spec.id}: ${spec.module} or the files in ${spec.folder} changed since this version was first scored. Give the new version its own id, or pass --accept-changed ${spec.id}.`,
        );
      folder = spec.folder ? snapshot(spec.folder, checksum) : undefined;
    } else if (before && snapshotted(before.checksum)) {
      checksum = before.checksum; // the folder is gone; the snapshot taken when it was first scored remains
      folder = `${join(CACHE, "models", checksum.slice(0, 16))}/`;
    } else {
      throw new Error(`${spec.id}: ${spec.folder} not found and never snapshotted`);
    }
    // The date the version was made: the module file's modification time.
    const date =
      spec.date ??
      (before?.checksum === checksum ? before.date : statSync(spec.module).mtime.toISOString().slice(0, 16));
    known[spec.id] = { checksum, date };
    systems.push({
      id: spec.id, lang: spec.lang, kind: spec.kind, checksum, date, folder, module: spec.module,
      ships: false, note: spec.note,
    }); // prettier-ignore
  }
  writeFileSync(MODELS_JSON, `${JSON.stringify(known, null, 2)}\n`);
  return systems;
}
