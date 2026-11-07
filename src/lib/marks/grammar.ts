import { createBinaryModuleFromUrl, Dialect, LocalLinter, SuggestionKind, type Lint } from "harper.js";
import { browser } from "#imports";
import type { Candidate } from "@/lib/words/engine";
import type { Mark } from "./types";

/**
 * Grammar Marks come from Harper (Apache-2.0, https://github.com/automattic/harper),
 * a rule-based English checker compiled to WebAssembly. It runs here in the
 * background worker, off every page's main thread; a paragraph takes a few ms.
 *
 * Only the kinds of lint that point at a mistake are kept. Style, readability
 * and formatting advice isn't a mistake, and spelling has its own Marks.
 */
const KINDS = new Set([
  "Agreement",
  "BoundaryError",
  "Eggcorn",
  "Grammar",
  "Malapropism",
  "Miscellaneous",
  "Repetition",
  "Typo",
  "Usage",
  "WordChoice",
]);

/** Rules of other kinds that are mistakes too: "Its a nice day". */
const EXTRA_RULES = new Set(["ItsContraction"]);

/**
 * Rules that misfired on correct writing, found by linting ~5,000 sentences
 * of READMEs and everyday messages: "get back to you tomorrow" → "your",
 * "compiles to readable" → "too", "dedent" → "indent", "cloneable" → "clone able".
 */
const OFF = [
  "PossessiveYour",
  "MissingTo",
  "WrongNegative",
  "ToTwoToo",
  "ThatThan",
  "SplitWords",
  "CompoundNouns",
  "PhrasalVerbAsCompoundNoun",
  "MissingPreposition",
  "MassNouns",
  "SpellCheck",
  "SentenceCapitalization",
  "OrthographicConsistency",
];

let linter: Promise<LocalLinter> | null = null;

function loadLinter(): Promise<LocalLinter> {
  linter ??= (async () => {
    const binary = createBinaryModuleFromUrl(browser.runtime.getURL("/harper/harper.wasm" as never), "full");
    const l = new LocalLinter({ binary, dialect: Dialect.American });
    await l.setup();
    const config = await l.getLintConfig();
    for (const rule of OFF) if (rule in config) config[rule] = false;
    await l.setLintConfig(config);
    return l;
  })().catch((error: unknown) => {
    // A failed load (the worker stopping mid-fetch) must not stick.
    linter = null;
    throw error;
  });
  return linter;
}

/**
 * Harper counts in Unicode scalar values (an emoji is one); the page counts
 * UTF-16 code units (an emoji is two). Maps one to the other for `text`.
 */
function scalarToUtf16(text: string): (scalar: number) => number {
  const map: number[] = [];
  let unit = 0;
  for (const ch of text) {
    map.push(unit);
    unit += ch.length;
  }
  map.push(unit);
  return (scalar) => map[Math.min(scalar, map.length - 1)];
}

function candidatesOf(lint: Lint, original: string): Candidate[] {
  const out: Candidate[] = [];
  for (const s of lint.suggestions()) {
    const kind = s.kind();
    const text =
      kind === SuggestionKind.Remove
        ? ""
        : kind === SuggestionKind.InsertAfter
          ? original + s.get_replacement_text()
          : s.get_replacement_text();
    if (text !== original && !out.some((c) => c.word === text)) out.push({ word: text, kind: "grammar" });
  }
  return out.slice(0, 4);
}

/** Grammar Marks for English `text`. */
export async function grammarMarks(text: string): Promise<Mark[]> {
  if (!/\p{L}/u.test(text)) return [];
  const l = await loadLinter();
  const organized = await l.organizedLints(text, { language: "plaintext" });
  const at = scalarToUtf16(text);
  const marks: Mark[] = [];
  for (const [rule, lints] of Object.entries(organized)) {
    for (const lint of lints) {
      if (!KINDS.has(lint.lint_kind()) && !EXTRA_RULES.has(rule)) continue;
      const span = lint.span();
      const start = at(span.start);
      const end = at(span.end);
      const original = text.slice(start, end);
      const candidates = candidatesOf(lint, original);
      if (end <= start || !candidates.length) continue;
      marks.push({ start, end, text: original, kind: "grammar", candidates, message: lint.message() });
    }
  }
  return marks;
}
