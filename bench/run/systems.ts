/**
 * Turns the registry into runnable systems: canonical checksums, a snapshot of each
 * model's files in the cache, the date each version was first seen, which version ships,
 * and a Harper+model merged system for every English model.
 *
 * `bench/models.json` (committed) remembers each id's checksum. A folder whose files
 * changed under the same id is refused: retraining into an old folder would otherwise
 * rewrite that version's history without anyone noticing.
 */
import { createHash } from "node:crypto";
import {
  cpSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { BENCH, CACHE, ROOT } from "./paths";
import { closure, packageVersions, runtime } from "./sources";
import type { Lang, System, SystemSpec } from "./types";

const MODEL_FILES = ["model.int8.onnx", "labels.json", "vocab.txt", "vocab.json"];
const MODELS_JSON = join(BENCH, "models.json");

const sha256 = (data: string | Buffer) => createHash("sha256").update(data).digest("hex");

/** JSON with keys sorted, so formatting and key order don't change a checksum. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : 1));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

/** A model folder's checksum: its weights' bytes, its labels and vocabulary as data. */
export function modelChecksum(folder: string): string {
  const parts = MODEL_FILES.filter((f) => existsSync(join(folder, f))).map((f) => {
    const raw = readFileSync(join(folder, f));
    if (f.endsWith(".json")) return `${f}:${sha256(canonical(JSON.parse(raw.toString("utf8"))))}`;
    if (f.endsWith(".txt")) return `${f}:${sha256(raw.toString("utf8").replaceAll("\r\n", "\n").trimEnd())}`;
    return `${f}:${sha256(raw)}`;
  });
  if (!parts.some((p) => p.startsWith("model.int8.onnx:"))) throw new Error(`${folder}: no model.int8.onnx`);
  return sha256(parts.join("\n"));
}

/** Every file under a folder, in a stable order. */
function filesUnder(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => (a.name < b.name ? -1 : 1))
    .flatMap((e) => (e.isDirectory() ? filesUnder(join(dir, e.name)) : [join(dir, e.name)]));
}

const SRC = join(ROOT, "src/");

/**
 * A module system's checksum: its own code (the module and every file it imports from
 * outside the extension's src/, which the code checksum covers) and every file in its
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
  (JSON.parse(readFileSync(join(ROOT, "node_modules", name, "package.json"), "utf8")) as { version: string }).version;

/**
 * What decides every system's output besides its own version (`sources.ts`): the code the
 * worker and the merge load, the extension's code the registered modules load (their own
 * code is in their checksum), the packages all of them load, and the runtime.
 */
export function codeChecksum(modules: string[] = []): string {
  const entries = ["run/worker.ts", "run/merge.ts", "node/register.mjs", "node/loader.mjs", "node/shim.ts"];
  const runner = closure(entries.map((f) => join(BENCH, f)));
  const used = closure(modules);
  const files = [...new Set([...runner.files, ...used.files.filter((f) => f.startsWith(SRC))])].sort();
  const packages = { ...runner.packages };
  for (const [name, dirs] of Object.entries(used.packages)) packages[name] = [...(packages[name] ?? []), ...dirs];
  const parts = files.map((f) => `${f.slice(ROOT.length)}:${sha256(readFileSync(f))}`);
  return sha256([...parts, ...packageVersions(packages), ...runtime()].join("\n"));
}

interface Known {
  checksum: string;
  date: string;
}

const snapshotted = (checksum: string) =>
  ["model.int8.onnx", ".complete"].some((f) => existsSync(join(CACHE, "models", checksum.slice(0, 16), f)));

function snapshot(folder: string, checksum: string, whole: boolean): string {
  const dest = join(CACHE, "models", checksum.slice(0, 16));
  const done = join(dest, ".complete");
  if (!existsSync(done)) {
    mkdirSync(dest, { recursive: true });
    if (whole) cpSync(folder, dest, { recursive: true });
    else for (const f of MODEL_FILES) if (existsSync(join(folder, f))) copyFileSync(join(folder, f), join(dest, f));
    writeFileSync(done, checksum);
  }
  return `${dest}/`;
}

export function resolveSystems(specs: SystemSpec[], acceptChanged: string[] = []): System[] {
  const known = (existsSync(MODELS_JSON) ? JSON.parse(readFileSync(MODELS_JSON, "utf8")) : {}) as Record<string, Known>;
  const shipped: Partial<Record<Lang, string>> = {};
  for (const lang of ["en", "es"] as const) {
    const folder = join(ROOT, "public/grammar", lang);
    if (existsSync(join(folder, "model.int8.onnx"))) shipped[lang] = modelChecksum(folder);
  }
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
    let checksum: string;
    let folder: string | undefined;
    const isModule = spec.kind === "module";
    if (isModule && !(spec.module && existsSync(spec.module)))
      throw new Error(`${spec.id}: module ${spec.module} not found`);
    if (isModule && (!spec.folder || existsSync(spec.folder))) {
      checksum = moduleChecksum(spec.module!, spec.folder);
      if (before && before.checksum !== checksum && !acceptChanged.includes(spec.id))
        throw new Error(
          `${spec.id}: ${spec.module} or the files in ${spec.folder} changed since this version was first scored. Give the new version its own id, or pass --accept-changed ${spec.id}.`,
        );
      folder = spec.folder ? snapshot(spec.folder, checksum, true) : undefined;
    } else if (spec.folder && existsSync(spec.folder)) {
      checksum = modelChecksum(spec.folder);
      if (before && before.checksum !== checksum && !acceptChanged.includes(spec.id))
        throw new Error(
          `${spec.id}: the files in ${spec.folder} changed since this version was first scored. Give the new model its own id, or pass --accept-changed ${spec.id}.`,
        );
      folder = snapshot(spec.folder, checksum, false);
    } else if (before && snapshotted(before.checksum)) {
      checksum = before.checksum; // the folder is gone; the snapshot taken when it was first scored remains
      folder = `${join(CACHE, "models", checksum.slice(0, 16))}/`;
    } else {
      throw new Error(`${spec.id}: ${spec.folder ?? spec.module} not found and never snapshotted`);
    }
    // The date the version was made: the model file's (a module's own file's) modification time.
    const made = isModule ? spec.module! : spec.folder && join(spec.folder, "model.int8.onnx");
    const mtime = made && existsSync(made) ? statSync(made).mtime : new Date();
    const date = spec.date ?? (before?.checksum === checksum ? before.date : mtime.toISOString().slice(0, 16));
    known[spec.id] = { checksum, date };
    systems.push({
      id: spec.id, lang: spec.lang, kind: spec.kind, checksum, date, folder, module: spec.module,
      ships: shipped[spec.lang] === checksum, note: spec.note,
    }); // prettier-ignore
  }
  const harperSystem = systems.find((s) => s.kind === "harper");
  for (const m of systems.filter((s) => s.lang === "en" && (s.kind === "model" || s.kind === "module"))) {
    if (!harperSystem) break;
    systems.push({
      id: `${harperSystem.id}+${m.id}`, lang: "en", kind: "merged", checksum: sha256(`${harperSystem.checksum}+${m.checksum}`),
      date: m.date, parts: [harperSystem.id, m.id], ships: m.ships,
    }); // prettier-ignore
  }
  writeFileSync(MODELS_JSON, `${JSON.stringify(known, null, 2)}\n`);
  return systems;
}
