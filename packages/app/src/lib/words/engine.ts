import { doubleMetaphone } from "double-metaphone";
import { APOSTROPHE_BONUS, CONTRACTION_RANK, CONTRACTION_SPELLINGS, CONTRACTIONS, FRAGMENTS } from "./contractions";
import { editDistance } from "./distance";
import { WEIGHTS } from "./weights";
import { SortedWordSet } from "./wordset";

export { editDistance, setKeyboardLayout } from "./distance";
export { SortedWordSet } from "./wordset";

/** One suggested word for the word at the caret. */
export interface Candidate {
  /** What goes into the text. */
  word: string;
  kind: "correction" | "completion" | "snippet" | "grammar";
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
/** A score above anything a near spelling gets: an exact contraction, a split with nothing close. */
const CERTAIN = 50;
/** A Personal word's score, before what any slip costs: above most common words. */
const PERSONAL = -2;

/**
 * A common word this far down the list may take a plain plural ("apps"); the
 * words above it are mostly ones that take none ("the", "about", "which").
 */
const PLURAL_MIN_RANK = 1000;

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

const frequency = (rank: number) => -Math.log(rank + 2);

/**
 * Corrections and Completions for one word, from the bundled frequency-ranked
 * list (and, in English, every known word). Pure and synchronous: build once,
 * call `analyze` per keystroke.
 */
export class WordEngine {
  /** Common words, most frequent first (index = rank). */
  private ranked: string[];
  private rankOf = new Map<string, number>();
  /** The ranked words in alphabetical order, for near spellings and prefixes. */
  private sorted: SortedWordSet;
  /** The rank of each word in `sorted`. */
  private rankAt: Uint32Array;
  private bySound = new Map<string, number[]>();
  /** Both pronunciations of each ranked word, by rank. */
  private soundOf: string[][] = [];
  private personal = new Set<string>();
  /** Personal words written with capitals, as written, by their lower case. */
  private personalForm = new Map<string, string>();

  /**
   * English gets sound-alike matching (Double Metaphone is English phonetics),
   * apostrophe-free contractions, run-together words and suggestions from the
   * whole known list; other languages match common words by spelling alone
   * (their known lists come from subtitles and hold typos).
   */
  private readonly english: boolean;

  /** Words known but never offered (names, slang from the subtitles). */
  private readonly seen: SortedWordSet | null;

  /**
   * `known`: every other correct spelling. In English these are offered too,
   * as rare words; `seen` holds the correct words that never are.
   */
  constructor(
    ranked: string[],
    private readonly known: SortedWordSet,
    options: { english?: boolean; seen?: SortedWordSet } = {},
  ) {
    this.english = options.english ?? true;
    this.seen = options.seen ?? null;
    this.ranked = ranked;
    ranked.forEach((word, i) => {
      if (!this.rankOf.has(word)) this.rankOf.set(word, i);
    });
    const order = [...this.rankOf.values()].filter((i) => ranked[i]).sort((a, b) => (ranked[a] < ranked[b] ? -1 : 1));
    this.sorted = new SortedWordSet(order.map((i) => ranked[i]).join("\n"));
    this.rankAt = Uint32Array.from(order);
    if (this.english) this.indexSounds();
  }

  private indexSounds() {
    this.ranked.forEach((word, i) => {
      const keys = doubleMetaphone(word);
      this.soundOf[i] = keys;
      for (const key of new Set(keys)) {
        if (!key) continue;
        const list = this.bySound.get(key);
        if (list) list.push(i);
        else this.bySound.set(key, [i]);
      }
    });
  }

  /** Words from the Personal Word List: always known, offered like common words. */
  setPersonalWords(words: string[]) {
    this.personal = new Set(words.map((w) => w.toLowerCase()));
    // A name keeps its capitals ("Pebblify", "McAllister") unless it's also an everyday word.
    this.personalForm = new Map(
      words.filter((w) => w !== w.toLowerCase() && !this.isListed(w.toLowerCase())).map((w) => [w.toLowerCase(), w]),
    );
  }

  private isListed(lower: string): boolean {
    return this.rankOf.has(lower) || this.known.has(lower) || !!this.seen?.has(lower);
  }

  /** A Candidate as it goes into the text: in the writer's casing, or a personal name's own. */
  private cased(word: string, casing: Casing): string {
    return this.personalForm.get(word) ?? applyCasing(word, casing);
  }

  isKnown(word: string): boolean {
    const lower = word.toLowerCase().replace(/’/g, "'");
    if (this.personal.has(lower)) return true;
    if (this.english && CONTRACTIONS[lower]) return false;
    if (this.isListed(lower)) return true;
    if (this.english && CONTRACTION_SPELLINGS.has(lower)) return true;
    // Elision in French, Italian and friends: "l'homme", "qu'il", "dell'anno".
    if (!this.english && /\p{L}'\p{L}/u.test(lower)) {
      return lower.split("'").every((part) => part.length <= 4 || this.isKnown(part));
    }
    if (this.english && this.isPlural(lower)) return true;
    // Possessives and the odd quoted word: "teacher's", "'cause".
    if (lower.endsWith("'s")) return this.isKnown(lower.slice(0, -2));
    if (lower.startsWith("'") || lower.endsWith("'")) {
      const bare = lower.replace(/^'+|'+$/g, "");
      return bare.length > 0 && this.isKnown(bare);
    }
    return false;
  }

  /**
   * A plural the lists lack ("apps"): of a common word far enough down the
   * list to be a noun, or of a personal word. The dictionary lists its own
   * plurals, so a rare word plus "s" it doesn't list is more often a slip
   * ("belives", "lawers"), and so is a very common word plus "s" ("thes").
   */
  private isPlural(lower: string): boolean {
    if (lower.length < 4 || !lower.endsWith("s") || lower.endsWith("ss") || lower.endsWith("'s")) return false;
    // Each singular only with the ending English gives it: "dishes" not
    // "dishs", "ponies" not "ponys", "quizzes" not "quizes"; none where the
    // ending is often wrong ("potatos", "themselfs", "aircrafts"), and never a
    // verb form or a degree ("preferreds", "cheapests").
    const plain = lower.slice(0, -1);
    const singulars: string[] = [];
    if (!/(?:s|x|z|ch|sh|[^aeiou]y|o|lf|af|craft|ed|est|ing|ly)$/.test(plain)) singulars.push(plain);
    if (/(?:ss|us|as|x|zz|ch|sh)es$/.test(lower)) singulars.push(lower.slice(0, -2));
    if (/[^aeiou]ies$/.test(lower)) singulars.push(`${lower.slice(0, -3)}y`);
    return singulars.some((w) => {
      if (w.length < 3) return false;
      if (this.personal.has(w)) return true;
      const rank = this.rankOf.get(w);
      return rank !== undefined && rank >= PLURAL_MIN_RANK;
    });
  }

  analyze(word: string): Analysis {
    if (!isJudgeable(word)) return { word, misspelled: false, candidates: [] };
    const lower = word.toLowerCase().replace(/’/g, "'");
    if (this.isKnown(lower)) return { word, misspelled: false, candidates: [] };

    const casing = casingOf(word);
    // One list, by score: a common word that starts with every letter typed
    // costs no slip, so "occas" gives "occasion" before "oscar". The score
    // depends on the letters alone, never on the caret.
    const best = new Map<string, { score: number; kind: "correction" | "completion" }>();
    const offer = (list: [string, number][], kind: "correction" | "completion", max: number) => {
      for (const [w, score] of list.slice(0, max)) {
        const prev = best.get(w);
        if (!prev || score > prev.score) best.set(w, { score, kind });
      }
    };
    offer(this.corrections(lower), "correction", MAX_CORRECTIONS);
    offer(this.completions(lower), "completion", MAX_COMPLETIONS);
    const words = [...best.entries()]
      .sort((a, b) => b[1].score - a[1].score)
      .slice(0, MAX_CANDIDATES)
      .map(([w, { kind }]) => ({ w, kind }));

    return {
      word,
      misspelled: true,
      candidates: words.map(({ w, kind }) => ({
        word: this.cased(w, casing),
        kind,
      })),
    };
  }

  /**
   * Common words that start with what was typed, scored like Corrections: the
   * word's frequency, with the first letter right, plus what a word whose
   * every letter so far is right earns. Personal words score as a near
   * Correction of them would.
   */
  private completions(prefix: string): [string, number][] {
    if (prefix.length < 2 || prefix.includes("'")) return [];
    const hits: number[] = [];
    for (let k = this.sorted.lowerBound(prefix); k < this.sorted.size; k++) {
      const w = this.sorted.at(k);
      if (!w.startsWith(prefix)) break;
      if (w.length > prefix.length) hits.push(this.rankAt[k]);
    }
    const personal = [...this.personal].filter((w) => w.startsWith(prefix) && w.length > prefix.length);
    return [
      ...personal.map((w): [string, number] => [w, PERSONAL]),
      ...hits
        .sort((a, b) => a - b)
        .map((i): [string, number] => [this.ranked[i], frequency(i) + WEIGHTS.firstLetter + WEIGHTS.completion]),
    ];
  }

  /**
   * Two common words run together ("findout", "alot"), as "find out". Scored
   * by the rarer half. A one-letter half must be "a" or "I", and come first
   * ("a lot", not "pacific a"); a two-letter one must be very common ("in",
   * not "un").
   */
  private splits(bare: string): [string, number][] {
    const out: [string, number][] = [];
    const rank = (half: string, first: boolean) => {
      if (half.length === 1 && (!first || (half !== "a" && half !== "i"))) return undefined;
      if (FRAGMENTS.has(half)) return undefined;
      const r = this.rankOf.get(half);
      const floor = half.length <= 2 ? WEIGHTS.splitShortRank : WEIGHTS.splitRank;
      return r !== undefined && r < floor ? r : undefined;
    };
    for (let k = 1; k < bare.length; k++) {
      const left = rank(bare.slice(0, k), true);
      const right = left === undefined ? undefined : rank(bare.slice(k), false);
      if (left === undefined || right === undefined) continue;
      const text = [bare.slice(0, k), bare.slice(k)].map((h) => (h === "i" ? "I" : h)).join(" ");
      out.push([text, frequency(Math.max(left, right)) + WEIGHTS.split + WEIGHTS.firstLetter]);
    }
    return out;
  }

  /** Likely intended words: close in spelling, or sounding the same. */
  private corrections(lower: string): [string, number][] {
    const W = WEIGHTS;
    const scores = new Map<string, number>();
    const bump = (w: string, score: number) => {
      const prev = scores.get(w);
      if (prev === undefined || score > prev) scores.set(w, score);
    };

    const bare = lower.replace(/'/g, "");
    const maxEdits = bare.length <= 3 ? 1 : 2;
    // Far sound-alikes go by the primary pronunciation only: the alternate one
    // is often so loose ("nolij" → "NL") that it matches half the dictionary.
    // A near spelling may match either: "thier" reads "0" first (as "the"
    // does) but "TR" second, as "their" does.
    const sounds = this.english ? doubleMetaphone(bare).filter(Boolean) : [];
    const [sound] = sounds;
    const alike = (keys: string[] | undefined) => !!keys && sounds.some((k) => keys.includes(k));
    const firstLetter = (w: string) => (w[0] === bare[0] ? W.firstLetter : 0);
    const score = (w: string, prior: number, d: number, soundsAlike: boolean) =>
      prior - (d - 1) * W.edit + firstLetter(w) + (soundsAlike ? W.sound : 0);

    // How close the nearest common word is: a split, or a far sound-alike, is
    // only worth offering when nothing common is a slip away.
    let nearest = Infinity;
    this.sorted.near(bare, maxEdits, (k, d) => {
      const i = this.rankAt[k];
      const w = this.ranked[i];
      if (d < nearest) nearest = d;
      bump(w, score(w, frequency(i), d, alike(this.soundOf[i])));
    });

    // Rare words ("gamet" → "gamut") take a flat prior below every common
    // word, and must be a near slip: they win only when clearly closer.
    if (this.english) {
      this.known.near(bare, Math.min(maxEdits, W.rareEdits), (k, d) => {
        const w = this.known.at(k);
        bump(w, score(w, W.rare, d, alike(doubleMetaphone(w))));
      });
    }

    // A split is certain only when nothing common is a slip away and no common
    // word starts with what's typed: "beautif" is "beautiful" half typed, not
    // "beaut if".
    const splits = this.english && !lower.includes("'") ? this.splits(bare) : [];
    splits.sort((a, b) => b[1] - a[1]);
    const next = this.sorted.lowerBound(bare);
    const certain = nearest > 1 && !(next < this.sorted.size && this.sorted.at(next).startsWith(bare));
    splits.forEach(([w, s], k) => bump(w, k === 0 && certain ? CERTAIN : s));

    // Spelled the way it sounds ("nolij" → "knowledge"), even when far apart
    // in letters. Not when a common word is a slip away, and only within a
    // share of the word's letters ("findout" isn't "wanted").
    const farOk = nearest > 1 && !splits.length;
    for (const i of (farOk && sound && this.bySound.get(sound)) || []) {
      const w = this.ranked[i];
      const longer = Math.max(w.length, bare.length);
      if (scores.has(w) || longer / Math.min(w.length, bare.length) > 2.2) continue;
      const cap = Math.floor(W.farRatio * longer);
      if (editDistance(bare, w, cap) > cap) continue;
      bump(w, frequency(i) - W.far + firstLetter(w));
    }

    // Contractions by their apostrophe-free spelling, wherever the apostrophe
    // went: "dont" and "is'nt" match exactly, "ins't" and "dosen't" closely.
    const apostrophe = lower.includes("'") ? APOSTROPHE_BONUS : 0;
    for (const [key, form] of this.english ? Object.entries(CONTRACTIONS) : []) {
      if (key === bare) {
        bump(form, CERTAIN * 2);
        continue;
      }
      const d = editDistance(bare, key, maxEdits);
      if (d > maxEdits) continue;
      bump(form, frequency(CONTRACTION_RANK) - (d - 1) * W.edit + firstLetter(key) + apostrophe);
    }

    for (const w of this.personal) {
      const d = editDistance(bare, w, maxEdits);
      if (d <= maxEdits) bump(w, PERSONAL - (d - 1) * W.edit);
    }

    return [...scores.entries()].sort((a, b) => b[1] - a[1]);
  }
}
