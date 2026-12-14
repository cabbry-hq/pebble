import { WEIGHTS } from "./weights";

/** The letter rows of a US keyboard, from the Q, A and Z keys rightwards. */
export const QWERTY = ["qwertyuiop", "asdfghjkl", "zxcvbnm"];

/**
 * Letter pairs dyslexic writers commonly swap (b/d, p/q, m/n) or that sound
 * alike (s/z, c/k). Like vowel-for-vowel swaps, they cost half an edit.
 */
const LOOK_ALIKE = ["bd", "pq", "mn", "sz", "ck", "cs", "fv", "ij", "uw", "gj"];

let layout = QWERTY;

/**
 * Substitution costs by char code, rebuilt when the layout changes. A lookup
 * table keeps the inner loop allocation-free.
 */
let SUB_COST = buildCosts(QWERTY);

function buildCosts(rows: string[]): Float32Array {
  const table = new Float32Array(128 * 128).fill(1);
  for (let c = 0; c < 128; c++) table[c * 128 + c] = 0;
  const set = (x: string, y: string, cost: number) => {
    const a = x.charCodeAt(0);
    const b = y.charCodeAt(0);
    if (!/^[a-z]$/.test(x) || !/^[a-z]$/.test(y) || a === b) return;
    table[a * 128 + b] = Math.min(table[a * 128 + b], cost);
    table[b * 128 + a] = table[a * 128 + b];
  };
  const vowels = "aeiouy";
  for (const x of vowels) for (const y of vowels) set(x, y, 0.5);
  for (const [x, y] of LOOK_ALIKE) set(x, y, 0.5);
  // A slipped finger: the key beside, or one of the two above or below
  // (rows are staggered, so "s" touches "w", "e", "z" and "x").
  rows.forEach((row, r) => {
    for (let i = 0; i < row.length; i++) {
      if (i + 1 < row.length) set(row[i], row[i + 1], WEIGHTS.neighbour);
      const below = rows[r + 1];
      if (!below) continue;
      if (i - 1 >= 0 && below[i - 1]) set(row[i], below[i - 1], WEIGHTS.neighbour);
      if (below[i]) set(row[i], below[i], WEIGHTS.neighbour);
    }
  });
  return table;
}

/**
 * The writer's keyboard, as its three letter rows (from the Q, A and Z
 * positions). Anything that isn't mostly a–z falls back to QWERTY: the costs
 * table only knows ASCII.
 */
export function setKeyboardLayout(rows: string[] | undefined): void {
  const clean = rows?.length === 3 ? rows.map((r) => r.toLowerCase()) : QWERTY;
  const letters = new Set(clean.join("").replace(/[^a-z]/g, ""));
  const next = letters.size >= 20 ? clean : QWERTY;
  if (next.join("|") === layout.join("|")) return;
  layout = next;
  SUB_COST = buildCosts(layout);
}

/** Rebuilds the costs after `WEIGHTS` changed (the benchmark's tuning). */
export function rebuildCosts(): void {
  SUB_COST = buildCosts(layout);
}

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
  if (a < 128 && b < 128) return SUB_COST[a * 128 + b];
  if (a === b) return 0;
  return baseOf(a) === baseOf(b) ? 0.5 : 1;
}

const H = "h".charCodeAt(0);
/** Letters an "h" pairs with into one sound: "ch", "sh", "th", "wh", "ph", "gh". */
const DIGRAPH_START = new Set(Array.from("cstwpg", (c) => c.charCodeAt(0)));
/**
 * The "h" of such a pair is easy to leave out or add ("wich" for "which"): it
 * costs half an edit, as a vowel swap does.
 */
const DIGRAPH_H = 0.5;

/**
 * One row of the distance table: the cost of turning the first `i` letters of
 * one word (whose `i`th letter is `ac`, preceded by `acPrev`) into each prefix
 * of `b`. Returns the row's minimum, so a caller can stop once it's too far.
 */
export function fillRow(
  b: string,
  i: number,
  ac: number,
  acPrev: number,
  prevPrev: Float32Array,
  prev: Float32Array,
  cur: Float32Array,
): number {
  cur[0] = i;
  let rowMin = i;
  const n = b.length;
  for (let j = 1; j <= n; j++) {
    const bc = b.charCodeAt(j - 1);
    let v = prev[j - 1] + subCost(ac, bc);
    const del = prev[j] + (ac === H && DIGRAPH_START.has(acPrev) ? DIGRAPH_H : 1);
    if (del < v) v = del;
    const ins = cur[j - 1] + (bc === H && j > 1 && DIGRAPH_START.has(b.charCodeAt(j - 2)) ? DIGRAPH_H : 1);
    if (ins < v) v = ins;
    if (j > 1 && ac === b.charCodeAt(j - 2) && acPrev === bc) {
      const swap = prevPrev[j - 2] + 1;
      if (swap < v) v = swap;
    }
    cur[j] = v;
    if (v < rowMin) rowMin = v;
  }
  return rowMin;
}

/** Reused DP rows: `editDistance` runs many times per keystroke. */
let ROWS = [new Float32Array(32), new Float32Array(32), new Float32Array(32)];

/**
 * Optimal-string-alignment distance (Levenshtein plus adjacent swaps, so
 * "freind" → "friend" costs 1), with cheaper vowel, look-alike and
 * neighbouring-key swaps. Gives up early once it must exceed `max`.
 */
export function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = b.length;
  if (ROWS[0].length <= n) ROWS = ROWS.map(() => new Float32Array(n + 16));
  let prevPrev = ROWS[0];
  let prev = ROWS[1];
  let cur = ROWS[2];
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    const rowMin = fillRow(b, i, a.charCodeAt(i - 1), i > 1 ? a.charCodeAt(i - 2) : -1, prevPrev, prev, cur);
    if (rowMin > max) return max + 1;
    const t = prevPrev;
    prevPrev = prev;
    prev = cur;
    cur = t;
  }
  return prev[n];
}
