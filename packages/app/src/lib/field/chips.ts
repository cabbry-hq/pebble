// Mentions and chips: pieces of a rich-text Field the writer can edit but
// shouldn't write over as words. Facebook (Lexical) and LinkedIn (Quill) build
// a mention from editable text the page styles as a chip; Slack's isn't
// editable at all. Marks read each as one object character (see
// marks/text.ts), and a Rewrite of the whole Field writes around them.

/** A mention or chip made of editable text, as the editors that build them mark it. */
const CHIP = '[data-lexical-text][spellcheck="false"], .ql-mention, [data-mention-id], span[spellcheck="false"]';

export function isChip(el: Element): boolean {
  return el.matches(CHIP);
}

/** A part of the Field's text to write over: `start`–`end` of the old text becomes `text`. */
export interface Part {
  start: number;
  end: number;
  text: string;
}

const OBJECT = "￼";
const space = (c: string | undefined) => c === undefined || /\s/.test(c);
/** Whether offset `i` falls inside a word of `t`. */
const midWord = (t: string, i: number) => i > 0 && i < t.length && !space(t[i - 1]) && !space(t[i]);

/**
 * The parts of `old` (a Field's text, each object in it as one object
 * character) to write so it reads `next`, without writing over an object.
 * `shown` is each object's text as `next` was written from it (a mention's
 * name), so `next` splits around them; the text between two objects is
 * compared on its own, and only the words that changed are written. Null when
 * `next` doesn't keep every object, in order, or drops all the text on one
 * side of one: then only the whole Field can be written.
 */
export function partsAround(old: string, shown: string[], next: string): Part[] | null {
  const olds = old.split(OBJECT);
  if (olds.length !== shown.length + 1 || shown.some((s) => !s)) return null;
  const news: string[] = [];
  let from = 0;
  for (const s of shown) {
    const at = next.indexOf(s, from);
    if (at < 0) return null;
    news.push(next.slice(from, at));
    from = at + s.length;
  }
  news.push(next.slice(from));
  const parts: Part[] = [];
  let base = 0;
  for (let i = 0; i < olds.length; i++) {
    const part = changed(olds[i], news[i]);
    if (part === null) return null;
    if (part) parts.push({ start: base + part.start, end: base + part.end, text: part.text });
    base += olds[i].length + 1;
  }
  return parts;
}

/** The words of `a` to write over so it reads `b`; undefined when it already does, null when it can't be said. */
function changed(a: string, b: string): Part | null | undefined {
  if (a === b) return undefined;
  let p = 0;
  while (p < a.length && p < b.length && a[p] === b[p]) p++;
  let s = 0;
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
  // Whole words, so the editor (and the writer's undo) sees a word replaced.
  while (p > 0 && (midWord(a, p) || midWord(b, p))) p--;
  while (s > 0 && (midWord(a, a.length - s) || midWord(b, b.length - s))) s--;
  if (p + s === b.length) {
    // Only words to delete: take in the word before them (or after), since an empty paste writes nothing.
    if (p > 0) {
      while (p > 0 && space(a[p - 1])) p--;
      while (p > 0 && !space(a[p - 1])) p--;
    } else if (s > 0) {
      while (s > 0 && space(a[a.length - s])) s--;
      while (s > 0 && !space(a[a.length - s])) s--;
    }
    if (p + s === b.length) return null;
  }
  return { start: p, end: a.length - s, text: b.slice(p, b.length - s) };
}

/** How an object reads in the box's `innerText`, which a Rewrite is written from: "" when it isn't shown. */
export function shownText(el: Element): string {
  return el instanceof HTMLElement && el.checkVisibility() ? el.innerText : "";
}
