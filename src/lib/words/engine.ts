import { doubleMetaphone } from "double-metaphone";

/** One suggested word for the word at the caret. */
export interface Candidate {
  /** What goes into the text. */
  word: string;
  kind: "correction" | "completion" | "snippet";
  /** A Snippet's name, shown in place of the text it types. */
  trigger?: string;
}

export interface Analysis {
  /** The word as typed. */
  word: string;
  /** True when the word is not a known spelling. */
  misspelled: boolean;
  /** Corrections first, then Completions. Empty when the word needs no help. */
  candidates: Candidate[];
}

const MAX_CORRECTIONS = 4;
const MAX_COMPLETIONS = 3;
const MAX_CANDIDATES = 6;

/**
 * Contractions typed without the apostrophe. "cant" and "wont" are real but
 * rare words, so the contraction wins.
 */
const CONTRACTIONS: Record<string, string> = {
  dont: "don't", doesnt: "doesn't", didnt: "didn't", cant: "can't", wont: "won't",
  isnt: "isn't", arent: "aren't", wasnt: "wasn't", werent: "weren't",
  hasnt: "hasn't", havent: "haven't", hadnt: "hadn't", couldnt: "couldn't",
  wouldnt: "wouldn't", shouldnt: "shouldn't", mustnt: "mustn't", neednt: "needn't",
  im: "I'm", ive: "I've", youre: "you're", youve: "you've", youll: "you'll",
  youd: "you'd", theyre: "they're", theyve: "they've", theyll: "they'll",
  theyd: "they'd", weve: "we've", thats: "that's", whats: "what's",
  theres: "there's", heres: "here's", wheres: "where's", whos: "who's",
  hows: "how's", shes: "she's", hes: "he's", itll: "it'll", lets: "let's",
  aint: "ain't", yall: "y'all",
};
/**
 * Contractions aren't in the ranked list, so they're scored as if they were
 * this common (about the rank of "want" or "think").
 */
const CONTRACTION_RANK = 100;
/** A typed apostrophe says a contraction was meant: "ins't", "does'nt". */
const APOSTROPHE_BONUS = 3;
const CONTRACTION_SPELLINGS = new Set(
  Object.values(CONTRACTIONS).map((w) => w.toLowerCase()),
);

/**
 * A large sorted word list kept as one string plus line offsets, so the
 * 240k-word "known but never suggested" list costs a few MB instead of a Set's
 * per-string overhead. Lookup is a binary search.
 */
export class SortedWordSet {
  private readonly text: string;
  private readonly starts: Uint32Array;

  constructor(sortedNewlineList: string) {
    this.text = sortedNewlineList;
    let count = sortedNewlineList.length ? 1 : 0;
    for (let i = 0; i < sortedNewlineList.length; i++) {
      if (sortedNewlineList.charCodeAt(i) === 10) count++;
    }
    this.starts = new Uint32Array(count + 1);
    let line = 0;
    if (count) this.starts[line++] = 0;
    for (let i = 0; i < sortedNewlineList.length; i++) {
      if (sortedNewlineList.charCodeAt(i) === 10) this.starts[line++] = i + 1;
    }
    this.starts[count] = sortedNewlineList.length + 1;
  }

  has(word: string): boolean {
    let lo = 0;
    let hi = this.starts.length - 2;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const entry = this.text.slice(this.starts[mid]!, this.starts[mid + 1]! - 1);
      if (entry === word) return true;
      if (entry < word) lo = mid + 1;
      else hi = mid - 1;
    }
    return false;
  }
}

/** Reused DP rows: `editDistance` runs ~10k times per keystroke. */
let ROWS = [new Float32Array(32), new Float32Array(32), new Float32Array(32)];

/**
 * Substitution costs by char code. Vowel-for-vowel swaps, and letter pairs
 * dyslexic writers commonly swap (b/d, p/q, m/n) or that sound alike (s/z,
 * c/k), cost half an edit. A lookup table keeps the inner loop allocation-free.
 */
const SUB_COST = (() => {
  const table = new Float32Array(128 * 128).fill(1);
  for (let c = 0; c < 128; c++) table[c * 128 + c] = 0;
  const half = (x: string, y: string) => {
    table[x.charCodeAt(0) * 128 + y.charCodeAt(0)] = 0.5;
    table[y.charCodeAt(0) * 128 + x.charCodeAt(0)] = 0.5;
  };
  const vowels = "aeiouy";
  for (const x of vowels) for (const y of vowels) if (x !== y) half(x, y);
  for (const [x, y] of ["bd", "pq", "mn", "sz", "ck", "cs", "fv", "ij", "uw", "gj"]) half(x!, y!);
  return table;
})();

/** A letter without its accents ("é" → "e"), for cheaper accent slips. */
const BASE = new Map<number, number>();
function baseOf(code: number): number {
  let base = BASE.get(code);
  if (base === undefined) {
    base = String.fromCharCode(code).normalize("NFD").charCodeAt(0);
    BASE.set(code, base);
  }
  return base;
}

/** What swapping one letter for another costs. Accent slips cost half, like vowel swaps. */
function subCost(a: number, b: number): number {
  if (a < 128 && b < 128) return SUB_COST[a * 128 + b]!;
  if (a === b) return 0;
  return baseOf(a) === baseOf(b) ? 0.5 : 1;
}

/**
 * Optimal-string-alignment distance (Levenshtein plus adjacent swaps, so
 * "freind" → "friend" costs 1), with cheaper vowel and look-alike swaps.
 * Gives up early once it must exceed `max`.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = b.length;
  if (ROWS[0]!.length <= n) ROWS = ROWS.map(() => new Float32Array(n + 16));
  let prevPrev = ROWS[0]!;
  let prev = ROWS[1]!;
  let cur = ROWS[2]!;
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const ac = a.charCodeAt(i - 1);
    const acPrev = i > 1 ? a.charCodeAt(i - 2) : -1;
    cur[0] = i;
    let rowMin = i;
    for (let j = 1; j <= n; j++) {
      const bc = b.charCodeAt(j - 1);
      let v = prev[j - 1] + subCost(ac, bc);
      const del = prev[j] + 1;
      if (del < v) v = del;
      const ins = cur[j - 1] + 1;
      if (ins < v) v = ins;
      if (j > 1 && ac === b.charCodeAt(j - 2) && acPrev === bc) {
        const swap = prevPrev[j - 2] + 1;
        if (swap < v) v = swap;
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    const t = prevPrev;
    prevPrev = prev;
    prev = cur;
    cur = t;
  }
  return prev[n];
}

type Casing = "lower" | "capital" | "upper";

function casingOf(word: string): Casing {
  if (word.length > 1 && word === word.toUpperCase()) return "upper";
  if (word[0] !== word[0].toLowerCase()) return "capital";
  return "lower";
}

function applyCasing(word: string, casing: Casing): string {
  if (word === "i") return "I";
  if (casing === "upper") return word.toUpperCase();
  if (casing === "capital") return word[0].toUpperCase() + word.slice(1);
  return word;
}

/** Words we never judge: acronyms, camelCase, anything with digits or symbols. */
function isJudgeable(word: string): boolean {
  if (word.length < 2) return false;
  if (!/^[\p{L}\p{M}']+$/u.test(word)) return false;
  if (/^[^a-z]*[A-Z][^a-z]*[A-Z]/.test(word)) return false; // ALLCAPS, initialisms
  if (/[a-z][A-Z]/.test(word)) return false; // camelCase
  return true;
}

/**
 * Corrections and Completions for one word, from the bundled frequency-ranked
 * list. Pure and synchronous: build once, call `analyze` per keystroke.
 */
export class WordEngine {
  /** Suggestable words, most frequent first (index = rank). */
  private ranked: string[];
  private rankOf = new Map<string, number>();
  /** Indices into `ranked`, grouped by word length. */
  private byLength: number[][] = [];
  /** Indices into `ranked`, sorted alphabetically, for prefix lookups. */
  private alphabetical: number[];
  private bySound = new Map<string, number[]>();
  /** Both pronunciations of each ranked word, by rank. */
  private soundOf: string[][] = [];
  private personal = new Set<string>();

  /**
   * English gets sound-alike matching (Double Metaphone is English phonetics)
   * and apostrophe-free contractions; other languages match by spelling alone.
   */
  private readonly english: boolean;

  constructor(
    ranked: string[],
    private readonly known: SortedWordSet,
    options: { english?: boolean } = {},
  ) {
    this.english = options.english ?? true;
    this.ranked = ranked;
    this.alphabetical = [];
    this.index();
  }

  private index() {
    this.rankOf.clear();
    this.byLength = [];
    this.bySound.clear();
    this.ranked.forEach((word, i) => {
      this.rankOf.set(word, i);
      (this.byLength[word.length] ??= []).push(i);
      if (!this.english) return;
      const keys = doubleMetaphone(word);
      this.soundOf[i] = keys;
      for (const key of new Set(keys)) {
        if (!key) continue;
        const list = this.bySound.get(key);
        if (list) list.push(i);
        else this.bySound.set(key, [i]);
      }
    });
    this.alphabetical = this.ranked
      .map((_, i) => i)
      .sort((a, b) => (this.ranked[a] < this.ranked[b] ? -1 : 1));
  }

  /** Words from the Personal Word List: always known, offered like common words. */
  setPersonalWords(words: string[]) {
    this.personal = new Set(words.map((w) => w.toLowerCase()));
  }

  isKnown(word: string): boolean {
    const lower = word.toLowerCase().replace(/’/g, "'");
    if (this.personal.has(lower)) return true;
    if (this.english && CONTRACTIONS[lower]) return false;
    if (this.rankOf.has(lower) || this.known.has(lower)) return true;
    if (this.english && CONTRACTION_SPELLINGS.has(lower)) return true;
    // Elision in French, Italian and friends: "l'homme", "qu'il", "dell'anno".
    if (!this.english && /\p{L}'\p{L}/u.test(lower)) {
      return lower.split("'").every((part) => part.length <= 4 || this.isKnown(part));
    }
    // Possessives and the odd quoted word: "teacher's", "'cause".
    if (lower.endsWith("'s")) return this.isKnown(lower.slice(0, -2));
    if (lower.startsWith("'") || lower.endsWith("'")) {
      const bare = lower.replace(/^'+|'+$/g, "");
      return bare.length > 0 && this.isKnown(bare);
    }
    return false;
  }

  analyze(word: string): Analysis {
    if (!isJudgeable(word)) return { word, misspelled: false, candidates: [] };
    const lower = word.toLowerCase().replace(/’/g, "'");
    if (this.isKnown(lower)) return { word, misspelled: false, candidates: [] };

    const casing = casingOf(word);
    const corrections = this.corrections(lower);
    const completions = this.completions(lower).filter(
      (w) => !corrections.includes(w),
    );
    const words = [
      ...corrections.slice(0, MAX_CORRECTIONS).map((w) => ({ w, kind: "correction" as const })),
      ...completions.slice(0, MAX_COMPLETIONS).map((w) => ({ w, kind: "completion" as const })),
    ].slice(0, MAX_CANDIDATES);

    return {
      word,
      misspelled: true,
      candidates: words.map(({ w, kind }) => ({
        word: applyCasing(w, casing),
        kind,
      })),
    };
  }

  /** Common words that start with what was typed. */
  private completions(prefix: string): string[] {
    if (prefix.length < 2 || prefix.includes("'")) return [];
    let lo = 0;
    let hi = this.alphabetical.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.ranked[this.alphabetical[mid]] < prefix) lo = mid + 1;
      else hi = mid;
    }
    const hits: number[] = [];
    for (let k = lo; k < this.alphabetical.length; k++) {
      const i = this.alphabetical[k];
      const w = this.ranked[i];
      if (!w.startsWith(prefix)) break;
      if (w.length > prefix.length) hits.push(i);
    }
    const personal = [...this.personal].filter(
      (w) => w.startsWith(prefix) && w.length > prefix.length,
    );
    return [...personal, ...hits.sort((a, b) => a - b).map((i) => this.ranked[i])];
  }

  /** Likely intended words: close in spelling, or sounding the same. */
  private corrections(lower: string): string[] {
    const scores = new Map<string, number>();
    const bump = (w: string, score: number) => {
      const prev = scores.get(w);
      if (prev === undefined || score > prev) scores.set(w, score);
    };

    const bare = lower.replace(/'/g, "");
    const maxEdits = bare.length <= 3 ? 1 : 2;
    // Only the primary pronunciation: the alternate one is often so loose
    // ("nolij" → "NL") that it matches half the dictionary.
    const [sound] = this.english ? doubleMetaphone(bare) : [""];
    const frequency = (rank: number) => -Math.log(rank + 2);
    const firstLetter = (w: string) => (w[0] === bare[0] ? 0.6 : 0);
    const soundsAlike = (i: number) => !!sound && !!this.soundOf[i]?.includes(sound);

    for (let len = bare.length - maxEdits; len <= bare.length + maxEdits; len++) {
      for (const i of this.byLength[len] ?? []) {
        const w = this.ranked[i];
        const d = editDistance(bare, w, maxEdits);
        if (d > maxEdits) continue;
        bump(
          w,
          frequency(i) - (d - 1) * 3.2 + firstLetter(w) + (soundsAlike(i) ? 3.2 : 0),
        );
      }
    }

    // Spelled the way it sounds ("nolij" → "knowledge"), even when far apart in letters.
    for (const i of (sound && this.bySound.get(sound)) || []) {
      const w = this.ranked[i];
      const ratio = Math.max(w.length, bare.length) / Math.min(w.length, bare.length);
      if (ratio > 2.2 || scores.has(w)) continue;
      bump(w, frequency(i) - 2.5 + firstLetter(w));
    }

    // Contractions by their apostrophe-free spelling, wherever the apostrophe
    // went: "dont" and "is'nt" match exactly, "ins't" and "dosen't" closely.
    const apostrophe = lower.includes("'") ? APOSTROPHE_BONUS : 0;
    for (const [key, form] of this.english ? Object.entries(CONTRACTIONS) : []) {
      if (key === bare) {
        bump(form, 100);
        continue;
      }
      const d = editDistance(bare, key, maxEdits);
      if (d > maxEdits) continue;
      bump(form, frequency(CONTRACTION_RANK) - (d - 1) * 3.2 + firstLetter(key) + apostrophe);
    }

    for (const w of this.personal) {
      const d = editDistance(bare, w, maxEdits);
      if (d <= maxEdits) bump(w, -2 - (d - 1) * 3.2);
    }

    return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([w]) => w);
  }
}
