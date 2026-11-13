import type { FieldBox } from "@/lib/field/caret";

/**
 * Where the document's text sits on screen. Docs says what the text is (see
 * bridge.ts) and, in its "annotated canvas", where it drew each piece of a
 * line: an invisible `<rect>` per run of one font, grouped by paragraph. It
 * doesn't say which characters of the text a piece is, so the pieces are
 * found in the text here, in reading order. Nothing in this file touches the
 * page.
 */

/** One piece of a line as Docs draws it. Boxes are in the Field's own coordinates. */
export interface Run {
  text: string;
  /** The CSS font it's drawn in, to measure where its letters fall. */
  font: string;
  left: number;
  top: number;
  width: number;
  height: number;
  /** Which paragraph it belongs to, counted down the page. */
  para: number;
  /** In the document's body, not a header, footer or footnote. */
  body: boolean;
}

export interface PlacedRun extends Run {
  /** Where it starts in the document's text. */
  at: number;
  /** How many of its characters are the text's: all of them, or fewer while Docs still shows a line as it was before the last keys. */
  length: number;
}

export interface Line {
  runs: PlacedRun[];
  top: number;
  bottom: number;
}

/** The width of `text` in `font`, in any unit: only ratios are used. */
export type Measure = (font: string, text: string) => number;

/** The caret, where both the text and the drawing know it: character `index` of `runs[run]` is the text's `offset`. */
export interface CaretHint {
  offset: number;
  run: number;
  index: number;
}

/** What the text holds between two pieces: spaces, line ends, and Docs' marks for sections and table cells. */
// oxlint-disable-next-line no-control-regex -- Docs marks its sections and table cells with control characters.
const GAP = /[\s\u0000-\u001f]/;
/** A piece that isn't where the last one ended is looked for this far on (a list's number, drawn but not in the text, sits between). */
const REACH = 4000;
/** Shorter pieces turn up by chance too often to be looked for. */
const FINDABLE = 4;
/** Docs draws a no-break space as it writes one; the text is compared with both as plain spaces. */
const plain = (s: string) => s.replace(/[   ]/g, " ");

function common(text: string, at: number, piece: string): number {
  let n = 0;
  while (n < piece.length && text[at + n] === piece[n]) n++;
  return n;
}

/**
 * Find each piece in the document's text. Docs draws only the pages near the
 * window, so the first piece can be anywhere in the text: the pieces are
 * pinned where one is certain (at the caret, at the document's start, or the
 * first that reads like nothing else) and followed from there both ways. A
 * piece that can't be found is left out.
 */
export function place(raw: string, runs: readonly Run[], caret?: CaretHint): PlacedRun[] {
  const text = plain(raw);
  const second = text.indexOf("\u0003", 1);
  const bodyEnd = second < 0 ? text.length : second;
  const placed = new Map<number, PlacedRun>();
  const put = (i: number, at: number, length = runs[i].text.length) => placed.set(i, { ...runs[i], at, length });
  const words = runs.map((r) => plain(r.text));
  const body = runs.map((r, i) => (r.body ? i : -1)).filter((i) => i >= 0);

  const pin = pinBody(text, bodyEnd, words, body, caret);
  if (pin) {
    put(body[pin.k], pin.at);
    let cursor = pin.at + words[body[pin.k]].length;
    for (let k = pin.k + 1; k < body.length; k++) {
      const i = body[k];
      const piece = words[i];
      let at = cursor;
      while (at < bodyEnd && GAP.test(text[at])) at++;
      if (!text.startsWith(piece, at)) {
        const found = piece.length >= FINDABLE ? text.indexOf(piece, cursor) : -1;
        if (found < 0 || found - cursor > REACH || found + piece.length > bodyEnd) {
          // The line as it was before the last keys: its start still reads the same.
          const n = common(text, at, piece);
          if (n > 1) put(i, at, n);
          continue;
        }
        at = found;
      }
      put(i, at);
      cursor = at + piece.length;
    }
    cursor = pin.at;
    for (let k = pin.k - 1; k >= 0; k--) {
      const i = body[k];
      const piece = words[i];
      let end = cursor;
      while (end > 0 && GAP.test(text[end - 1])) end--;
      let at = end - piece.length;
      if (at < 0 || !text.startsWith(piece, at)) {
        const found = piece.length >= FINDABLE && at >= 0 ? text.lastIndexOf(piece, at) : -1;
        if (found < 0 || cursor - found > REACH) continue;
        at = found;
      }
      put(i, at);
      cursor = at;
    }
  }

  // Headers, footers and footnotes come after the body in the text, whichever page draws them.
  let cursor = bodyEnd;
  runs.forEach((run, i) => {
    if (run.body) return;
    const piece = words[i];
    let at = cursor;
    while (at < text.length && GAP.test(text[at])) at++;
    if (!text.startsWith(piece, at)) at = text.indexOf(piece, bodyEnd);
    if (at < 0) return;
    put(i, at);
    cursor = at + piece.length;
  });

  return [...placed.entries()].sort((a, b) => a[0] - b[0]).map(([, run]) => run);
}

/** The one body piece whose place in the text is certain: `body[k]` starts at `at`. */
function pinBody(
  text: string,
  bodyEnd: number,
  words: readonly string[],
  body: readonly number[],
  caret?: CaretHint,
): { k: number; at: number } | null {
  if (caret) {
    const k = body.indexOf(caret.run);
    // Where the caret sits between two letters is measured, so it may be one off.
    for (const slip of [0, -1, 1]) {
      const at = caret.offset - caret.index + slip;
      if (k >= 0 && at >= 0 && text.startsWith(words[caret.run], at)) return { k, at };
    }
  }
  if (!body.length) return null;
  let start = 0;
  while (start < bodyEnd && GAP.test(text[start])) start++;
  if (text.startsWith(words[body[0]], start)) return { k: 0, at: start };
  for (let k = 0; k < body.length; k++) {
    const piece = words[body[k]];
    const at = text.indexOf(piece);
    if (at >= 0 && at + piece.length <= bodyEnd && text.indexOf(piece, at + 1) < 0) return { k, at };
  }
  return null;
}

/**
 * The part of the document `offset` is in: the body, or one header, footer or
 * footnote. Each starts with U+0003; the span is what comes after that mark,
 * up to the next part's.
 */
export function sectionAt(raw: string, offset: number): { start: number; end: number } {
  const mark = raw.lastIndexOf("\u0003", Math.max(offset - 1, 0));
  const next = raw.indexOf("\u0003", mark + 1);
  return { start: mark + 1, end: next < 0 ? raw.length : next };
}

/** The pieces as lines: pieces of one paragraph that overlap by half the shorter one's height (a line may mix font sizes). */
export function linesOf(runs: readonly PlacedRun[]): Line[] {
  const lines: Line[] = [];
  let line: Line | null = null;
  let para = -1;
  for (const run of runs) {
    const bottom = run.top + run.height;
    const overlap = line ? Math.min(line.bottom, bottom) - Math.max(line.top, run.top) : 0;
    if (line && run.para === para && overlap > Math.min(line.bottom - line.top, run.height) / 2) {
      line.runs.push(run);
      line.top = Math.min(line.top, run.top);
      line.bottom = Math.max(line.bottom, bottom);
    } else {
      line = { runs: [run], top: run.top, bottom };
      lines.push(line);
      para = run.para;
    }
  }
  return lines;
}

/** How far into the run the gap before its character `i` is. */
export function xIn(run: Run, i: number, measure: Measure): number {
  if (i <= 0) return 0;
  if (i >= run.text.length) return run.width;
  const whole = measure(run.font, run.text);
  return whole ? (run.width * measure(run.font, run.text.slice(0, i))) / whole : 0;
}

/** The gap between characters of the run nearest to `x` (from the run's left). */
export function indexAt(run: Run, x: number, measure: Measure): number {
  let lo = 0;
  let hi = run.text.length;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (xIn(run, mid, measure) <= x) lo = mid;
    else hi = mid;
  }
  return x - xIn(run, lo, measure) <= xIn(run, hi, measure) - x ? lo : hi;
}

/** Where each span of the text sits: one box per line it covers, none for text Docs hasn't drawn. */
export function spanBoxes(
  lines: readonly Line[],
  spans: readonly { start: number; end: number }[],
  measure: Measure,
): FieldBox[][] {
  return spans.map(({ start, end }) => {
    const boxes: FieldBox[] = [];
    for (const line of lines) {
      let left = Infinity;
      let right = -Infinity;
      for (const run of line.runs) {
        const from = Math.max(start, run.at) - run.at;
        const to = Math.min(end, run.at + run.length) - run.at;
        if (from >= to) continue;
        left = Math.min(left, run.left + xIn(run, from, measure));
        right = Math.max(right, run.left + xIn(run, to, measure));
      }
      if (right > left) boxes.push({ left, top: line.top, width: right - left, height: line.bottom - line.top });
    }
    return boxes;
  });
}

/** The piece closest to a point: the one the caret is in, or whose font an empty line borrows. */
export function nearestRun<R extends Run>(runs: readonly R[], x: number, y: number): R | null {
  let best: R | null = null;
  let bestDistance = Infinity;
  for (const run of runs) {
    const dy = Math.abs(y - Math.min(Math.max(y, run.top), run.top + run.height));
    const dx = Math.abs(x - Math.min(Math.max(x, run.left), run.left + run.width));
    // A piece on the caret's own line first, however far along it.
    const distance = dy * 1000 + dx;
    if (distance < bestDistance) [best, bestDistance] = [run, distance];
  }
  return best;
}
