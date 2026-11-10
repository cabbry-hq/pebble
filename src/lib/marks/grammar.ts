import { createBinaryModuleFromUrl, Dialect, LocalLinter, SuggestionKind, type Lint } from "harper.js";
import { browser } from "#imports";
import type { Candidate } from "@/lib/words/engine";
import type { EnglishVariant } from "./dialect";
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

/**
 * Rules of other kinds that are mistakes too: "Its a nice day", "more
 * smarter", "for all intensive purposes", "want to loose weight".
 */
const EXTRA_RULES = new Set(["ItsContraction", "AdjectiveDoubleDegree", "AllIntentsAndPurposes", "ToLoseTooLoose"]);

/**
 * The label before a grammar Mark's fixes: a few plain words for the kind of
 * slip. Harper's own messages can read like a textbook ("The form of the verb
 * must agree in grammatical number with the pronoun"); this says "Verb form".
 */
const RULE_LABELS: Record<string, string> = {
  AnA: "a or an",
  ItsContraction: "it's or its",
  TheirToThere: "Wrong word",
  ThereToTheir: "Wrong word",
  ThenThan: "Wrong word",
  ModalOf: "Wrong word",
  NounVerbConfusion: "Wrong word",
  ToLoseTooLoose: "Wrong word",
  AdjectiveDoubleDegree: "Extra word",
  AllIntentsAndPurposes: "Wrong phrase",
};
const KIND_LABELS: Record<string, string> = {
  Agreement: "Verb form",
  BoundaryError: "Spacing",
  Eggcorn: "Wrong phrase",
  Malapropism: "Wrong word",
  Repetition: "Repeated word",
  Typo: "Typo",
  Usage: "Word choice",
  WordChoice: "Word choice",
};
export const labelFor = (rule: string, kind: string): string => RULE_LABELS[rule] ?? KIND_LABELS[kind] ?? "Grammar";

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

const DIALECTS: Record<Exclude<EnglishVariant, "auto">, Dialect> = {
  us: Dialect.American,
  gb: Dialect.British,
  au: Dialect.Australian,
  ca: Dialect.Canadian,
  in: Dialect.Indian,
};

let linter: Promise<LocalLinter> | null = null;
let dialect: Dialect = Dialect.American;
/**
 * Every tab shares one linter, and switching its dialect frees what a check
 * in flight is using: each check runs alone, its dialect switch included.
 */
let queue: Promise<unknown> = Promise.resolve();

function alone<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
}

async function configure(l: LocalLinter) {
  const config = await l.getLintConfig();
  for (const rule of OFF) if (rule in config) config[rule] = false;
  await l.setLintConfig(config);
}

function loadLinter(): Promise<LocalLinter> {
  linter ??= (async () => {
    const binary = createBinaryModuleFromUrl(browser.runtime.getURL("/harper/harper.wasm" as never), "full");
    const l = new LocalLinter({ binary, dialect });
    await l.setup();
    await configure(l);
    return l;
  })().catch((error: unknown) => {
    // A failed load (the worker stopping mid-fetch) must not stick.
    linter = null;
    throw error;
  });
  return linter;
}

/** The linter, set to `variant`'s rules (switching keeps the rules turned off). */
async function linterFor(variant: Exclude<EnglishVariant, "auto">): Promise<LocalLinter> {
  const l = await loadLinter();
  const want = DIALECTS[variant];
  if (want !== dialect) {
    await l.setDialect(want);
    await configure(l);
    dialect = want;
  }
  return l;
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

/** Grammar Marks for English `text`, by the rules of one variant of English. */
export async function grammarMarks(text: string, variant: Exclude<EnglishVariant, "auto"> = "us"): Promise<Mark[]> {
  if (!/\p{L}/u.test(text)) return [];
  // Read into plain Marks inside the turn: a Lint points into the linter's memory.
  return alone(async () =>
    toMarks(text, await (await linterFor(variant)).organizedLints(text, { language: "plaintext" })),
  );
}

function toMarks(text: string, organized: Record<string, Lint[]>): Mark[] {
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
      marks.push({
        start,
        end,
        text: original,
        kind: "grammar",
        candidates,
        message: lint.message(),
        label: labelFor(rule, lint.lint_kind()),
      });
    }
  }
  return marks;
}
