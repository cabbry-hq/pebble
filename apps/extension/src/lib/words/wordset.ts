import { fillRow } from "./distance";

/**
 * A large sorted word list kept as one string plus line offsets, so the
 * 240k-word known list costs a few MB instead of a Set's per-string overhead.
 * Lookup is a binary search; `near` finds every word within a few edits.
 */
export class SortedWordSet {
  private readonly text: string;
  private readonly starts: Uint32Array;
  /** Letters each word shares with the one before it; built on the first `near`. */
  private shared: Uint8Array | null = null;
  private rows: Float32Array[] = [];
  readonly size: number;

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
    this.size = count;
  }

  /** The word at sorted position `i`. */
  at(i: number): string {
    return this.text.slice(this.starts[i], this.starts[i + 1] - 1);
  }

  /** The first position whose word is not before `word`. */
  lowerBound(word: string): number {
    let lo = 0;
    let hi = this.size;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.at(mid) < word) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  has(word: string): boolean {
    const i = this.lowerBound(word);
    return i < this.size && this.at(i) === word;
  }

  private index(): Uint8Array {
    const shared = new Uint8Array(this.size);
    const { text, starts } = this;
    let longest = 0;
    for (let i = 0; i < this.size; i++) {
      const s = starts[i];
      const len = starts[i + 1] - 1 - s;
      if (len > longest) longest = len;
      if (i === 0) continue;
      const p = starts[i - 1];
      const max = Math.min(len, starts[i] - 1 - p, 255);
      let k = 0;
      while (k < max && text.charCodeAt(s + k) === text.charCodeAt(p + k)) k++;
      shared[i] = k;
    }
    this.rows = Array.from({ length: longest + 1 }, () => new Float32Array(0));
    return shared;
  }

  /**
   * Every word within `max` edits of `word` (see `editDistance`), as
   * `visit(position, distance)`. The sorted list is walked as if it were a
   * trie: words sharing a prefix share its rows of the distance table, and a
   * prefix already too far skips every word that starts with it.
   */
  near(word: string, max: number, visit: (i: number, distance: number) => void): void {
    this.shared ??= this.index();
    const { text, starts, shared } = this;
    const n = word.length;
    const rows = this.rows;
    if (rows[0].length < n + 1) for (let d = 0; d < rows.length; d++) rows[d] = new Float32Array(n + 8);
    for (let j = 0; j <= n; j++) rows[0][j] = j;
    // How many letters of the current word have their row filled in.
    let depth = 0;
    let i = 0;
    while (i < this.size) {
      const s = starts[i];
      const len = starts[i + 1] - 1 - s;
      let d = Math.min(shared[i], depth) + 1;
      let dead = false;
      for (; d <= len; d++) {
        const ac = text.charCodeAt(s + d - 1);
        const acPrev = d > 1 ? text.charCodeAt(s + d - 2) : -1;
        const rowMin = fillRow(word, d, ac, acPrev, rows[d > 1 ? d - 2 : 0], rows[d - 1], rows[d]);
        if (rowMin > max) {
          dead = true;
          break;
        }
      }
      if (dead) {
        // Every following word with this word's first `d` letters is too far as well.
        depth = d - 1;
        i++;
        while (i < this.size && shared[i] >= d) i++;
        continue;
      }
      depth = len;
      const distance = rows[len][n];
      if (distance <= max) visit(i, distance);
      i++;
    }
  }
}
