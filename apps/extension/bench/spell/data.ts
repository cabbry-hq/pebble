/**
 * Builds the spelling sets the Candidate scorer reads, from pinned downloads.
 *
 *   node --experimental-transform-types --no-warnings bench/spell/data.ts
 *
 * Downloads and built sets stay in ~/.cache/pebble-bench/spell/. Only the item
 * ids and their split go into git (bench/spell/items/<set>.tsv), so a rebuild
 * can be checked against them.
 */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { SortedWordSet } from "../../../../packages/app/src/lib/words/engine.ts";
import type { Item } from "./types.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const SPELL_CACHE = join(process.env.PEBBLE_BENCH_CACHE ?? join(homedir(), ".cache", "pebble-bench"), "spell");
const ITEMS = join(ROOT, "bench/spell/items");

/** Every download, with the SHA-256 it had when the sets were first built. */
const SOURCES = {
  qspell: {
    url: "https://zenodo.org/api/records/3570912/files/corpus-webis-qspell-17.zip/content",
    file: "qspell.zip",
    sha256: "f13bd165544ab2ac75d63de4334feb86d74d1b3dfbe48d79423133552b5054e4",
  },
  wikiList: {
    // A live wiki page: its checksum changes when editors add typos, which the item list then shows.
    url: "https://en.wikipedia.org/w/index.php?title=Wikipedia:Lists_of_common_misspellings/For_machines&action=raw",
    file: "wiki-misspellings.txt",
    sha256: "3b6a9290e5aaad968da7ec769a5174adb45247688ef7ae097fd2dd80237a3050",
  },
};

/** Half the items tune weights ("dev"), the other half is reported ("test"). Decided by a hash of the id. */
export function splitOf(set: string, id: string): "dev" | "test" {
  return createHash("sha256").update(`${set}\t${id}`).digest()[0] % 2 === 0 ? "dev" : "test";
}

async function download(name: keyof typeof SOURCES): Promise<string> {
  const src = SOURCES[name];
  const path = join(SPELL_CACHE, "raw", src.file);
  if (!existsSync(path)) {
    mkdirSync(join(SPELL_CACHE, "raw"), { recursive: true });
    const res = await fetch(src.url, { headers: { "user-agent": "pebble-bench/1" } });
    if (!res.ok) throw new Error(`${src.url}: HTTP ${res.status}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  const sha = createHash("sha256").update(readFileSync(path)).digest("hex");
  if (sha !== src.sha256) console.warn(`${src.file}: checksum ${sha} differs from the pinned one`);
  return path;
}

const WORD = /^[a-z]+$/;

function lists() {
  const dir = join(ROOT, "../../packages/app/public/words");
  const ranked = new Set(readFileSync(join(dir, "ranked.txt"), "utf8").split("\n"));
  const [known, seen] = ["known", "seen"].map((l) => new SortedWordSet(readFileSync(join(dir, `${l}.txt`), "utf8")));
  return (w: string) => ranked.has(w) || known.has(w) || seen.has(w);
}

/** Webis-QSpell-17: search queries, each with the corrections annotators agreed are possible. */
function qspell(zip: string, isKnown: (w: string) => boolean): Item[] {
  const dir = join(SPELL_CACHE, "raw/qspell");
  mkdirSync(dir, { recursive: true });
  execFileSync("unzip", ["-o", "-q", zip, "-d", dir]);
  const csv = readFileSync(join(dir, "corpus-webis-qspell-17.csv"), "utf8");
  const items: Item[] = [];
  const seen = new Set<string>();
  const correct = new Set<string>();
  for (const line of csv.split("\n")) {
    const [id, query, ...fixes] = line.trim().split(";");
    if (!id || !query || !fixes.length) continue;
    const q = query.split(" ");
    if (fixes.every((f) => f === query)) {
      // Unchanged by every annotator: each word is spelled as meant. Counted once per word.
      q.forEach((w, k) => {
        if (!WORD.test(w) || w.length < 2 || correct.has(w)) return;
        correct.add(w);
        items.push({ id: `${id}:${k}`, kind: "correct", word: w, gold: [] });
      });
      continue;
    }
    // One word wrong, mended into one word or split into two.
    const gold = new Map<number, Set<string>>();
    let kind: Item["kind"] | null = null;
    for (const fix of fixes) {
      const f = fix.split(" ");
      if (f.length === q.length) {
        const diff = q.flatMap((w, k) => (w === f[k] ? [] : [k]));
        if (diff.length !== 1) continue;
        const [k] = diff;
        if (!WORD.test(q[k]) || !WORD.test(f[k]) || isKnown(q[k])) continue;
        if (kind === "split") continue;
        kind = "nonword";
        (gold.get(k) ?? gold.set(k, new Set()).get(k)!).add(f[k]);
      } else if (f.length === q.length + 1) {
        const k = q.findIndex((w, i) => w !== f[i]);
        if (k < 0 || q[k] !== f[k] + f[k + 1] || q.slice(k + 1).join(" ") !== f.slice(k + 2).join(" ")) continue;
        if (!WORD.test(q[k]) || isKnown(q[k]) || kind === "nonword") continue;
        kind = "split";
        (gold.get(k) ?? gold.set(k, new Set()).get(k)!).add(`${f[k]} ${f[k + 1]}`);
      }
    }
    if (!kind || gold.size !== 1) continue;
    const [[k, words]] = [...gold];
    const key = `${q[k]}\t${[...words].sort().join("|")}`;
    if (seen.has(key)) continue; // the same typo in another query
    seen.add(key);
    items.push({ id: `${id}:${k}`, kind, word: q[k], gold: [...words] });
  }
  return items;
}

/** Wikipedia's copy-edits: one word that isn't a word, replaced by one that is. */
function realfix(isKnown: (w: string) => boolean): Item[] {
  const path = join(SPELL_CACHE, "../legacy/real_en_gec.jsonl");
  if (!existsSync(path)) throw new Error(`${path} is missing (the Wikipedia copy-edit set)`);
  const items: Item[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    if (!line.trim()) continue;
    const row = JSON.parse(line) as { revid: number; edits: { start: number; wrong: string; right: string }[] };
    for (const e of row.edits) {
      const wrong = e.wrong.toLowerCase();
      const right = e.right.toLowerCase();
      if (/^[A-Z]{2,}$/.test(e.wrong)) continue; // initialisms aren't judged
      if (!WORD.test(wrong) || isKnown(wrong) || wrong === right) continue;
      if (WORD.test(right)) items.push({ id: `${row.revid}:${e.start}`, kind: "nonword", word: wrong, gold: [right] });
      else if (/^[a-z]+ [a-z]+$/.test(right) && right.replace(" ", "") === wrong)
        items.push({ id: `${row.revid}:${e.start}`, kind: "split", word: wrong, gold: [right] });
    }
  }
  return items;
}

/** Wikipedia's list of common misspellings: `typo->fix` or `typo->fix, other fix`. */
function wikiList(path: string, isKnown: (w: string) => boolean): Item[] {
  const items: Item[] = [];
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = /^\s*([a-z]+)->(.+)$/.exec(line);
    if (!m) continue;
    const [, typo, rest] = m;
    if (isKnown(typo)) continue;
    const gold = rest.split(",").map((g) => g.trim().toLowerCase());
    if (!gold.every((g) => /^[a-z]+( [a-z]+)?$/.test(g))) continue;
    const split = gold.some((g) => g.includes(" ") && g.replace(" ", "") === typo);
    if (gold.some((g) => g.includes(" ")) && !split) continue;
    // The id is a hash, so the committed item list doesn't copy the page; the split stays the typo's.
    const id = createHash("sha256").update(typo).digest("hex").slice(0, 16);
    items.push({ id, kind: split ? "split" : "nonword", word: typo, gold, split: splitOf("wiki-list", typo) });
  }
  return items;
}

/** The examples that started this work. */
const EXAMPLES: Item[] = [
  { id: "gamet", kind: "nonword", word: "gamet", gold: ["gamut"] },
  { id: "findout", kind: "split", word: "findout", gold: ["find out"] },
  { id: "matwd", kind: "nonword", word: "matwd", gold: ["mated", "matted", "matched"] },
  { id: "alot", kind: "split", word: "alot", gold: ["a lot"] },
  { id: "infront", kind: "split", word: "infront", gold: ["in front"] },
];

export function loadSets(): Record<string, Item[]> {
  const dir = join(SPELL_CACHE, "sets");
  if (!existsSync(dir)) throw new Error("No spelling sets yet: run bench/spell/data.ts first");
  const sets: Record<string, Item[]> = {};
  for (const file of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
    sets[file.replace(/\.json$/, "")] = JSON.parse(readFileSync(join(dir, file), "utf8")) as Item[];
  }
  return sets;
}

async function main() {
  const isKnown = lists();
  const sets: Record<string, Item[]> = {
    qspell: qspell(await download("qspell"), isKnown),
    "wiki-fix": realfix(isKnown),
    "wiki-list": wikiList(await download("wikiList"), isKnown),
    examples: EXAMPLES,
  };
  mkdirSync(join(SPELL_CACHE, "sets"), { recursive: true });
  mkdirSync(ITEMS, { recursive: true });
  for (const [name, items] of Object.entries(sets)) {
    for (const item of items) item.split ??= name === "examples" ? "test" : splitOf(name, item.id);
    writeFileSync(join(SPELL_CACHE, "sets", `${name}.json`), JSON.stringify(items));
    writeFileSync(
      join(ITEMS, `${name}.tsv`),
      ["id\tkind\tsplit", ...items.map((i) => `${i.id}\t${i.kind}\t${i.split}`)].join("\n") + "\n",
    );
    const counts = Object.entries(Object.groupBy(items, (i) => i.kind)).map(([k, v]) => `${k} ${v.length}`);
    console.log(`${name}: ${counts.join(", ")}`);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
