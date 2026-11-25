import { isChip } from "@/lib/field/chips";
import { drawnField } from "@/lib/field/drawn";
import type { WordAtCaret } from "@/lib/field/field";
import { skipped } from "@/lib/field/skip";

/**
 * A Field's text as one string, and for rich text where each piece of it
 * lives in the page. Marks are found in `text`; `locate` turns a span back
 * into something the Field can select and replace.
 */
export interface FieldText {
  text: string;
  /** Rich text only: each text node and where its text starts in `text`, in order. */
  pieces?: { node: Text; at: number }[];
  /** Rich text only: the element behind each object character in `text`, in order. */
  objects?: Element[];
}

const INLINE = new Set([
  "A",
  "ABBR",
  "B",
  "BDI",
  "BDO",
  "CITE",
  "CODE",
  "DEL",
  "EM",
  "FONT",
  "I",
  "INS",
  "KBD",
  "MARK",
  "Q",
  "S",
  "SAMP",
  "SMALL",
  "SPAN",
  "STRIKE",
  "STRONG",
  "SUB",
  "SUP",
  "TIME",
  "U",
  "VAR",
]);
const BLOCK = new Set([
  "ADDRESS",
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "BR",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIGCAPTION",
  "FIGURE",
  "FOOTER",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "IMG",
  "LI",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TD",
  "TH",
  "TR",
  "UL",
]);
const SKIP = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "MATH"]);

/** Whether an element starts a new line of text (most tags are known; the rest ask CSS). */
function breaks(el: Element): boolean {
  if (INLINE.has(el.tagName)) return false;
  if (BLOCK.has(el.tagName)) return true;
  const display = getComputedStyle(el).display;
  return display !== "inline" && display !== "contents" && display !== "inline-block";
}

/**
 * Read a Field's text. Lines break where blocks do, so a word never joins
 * across paragraphs; pieces the writer can't edit (a mention chip, an
 * embedded card) and pieces that aren't their prose (code, hidden nodes, a
 * quoted mail: see field/skip.ts) stand in as one object character, so the
 * words around them don't join either and nothing inside them is checked.
 * Reading stops at `until`, when given.
 */
export function readFieldText(el: HTMLElement, until?: Node): FieldText {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return { text: el.value };
  // A Field that draws its own text says what it is; its offsets are the Field's own, as a text box's are.
  const drawn = drawnField(el);
  if (drawn) return { text: drawn.text() };
  const pieces: { node: Text; at: number }[] = [];
  const objects: Element[] = [];
  let text = "";
  const newline = () => {
    if (text && !text.endsWith("\n")) text += "\n";
  };
  let done = false;
  const walk = (parent: Node) => {
    for (let n = parent.firstChild; n && !done; n = n.nextSibling) {
      if (n === until) {
        done = true;
        return;
      }
      if (n.nodeType === Node.TEXT_NODE) {
        const t = (n as Text).data;
        if (!t) continue;
        pieces.push({ node: n as Text, at: text.length });
        text += t;
        continue;
      }
      if (n.nodeType !== Node.ELEMENT_NODE) continue;
      const child = n as HTMLElement;
      if (SKIP.has(child.tagName.toUpperCase())) continue;
      if (!child.isContentEditable || skipped(child) || isChip(child)) {
        objects.push(child);
        text += "￼";
        continue;
      }
      const block = breaks(child);
      if (block) newline();
      if (child.tagName !== "BR") walk(child);
      if (block) newline();
    }
  };
  walk(el);
  return { text, pieces, objects };
}

/** The piece holding text offset `at` (the one it falls inside, or ends). */
function pieceAt(pieces: NonNullable<FieldText["pieces"]>, at: number) {
  let lo = 0;
  let hi = pieces.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pieces[mid].at <= at) lo = mid;
    else hi = mid - 1;
  }
  return pieces[lo];
}

/**
 * The span `start`–`end` as a word the Field can replace, if it still reads
 * `expected`. Rich text: the text node holding it, or a Range when it crosses
 * formatting.
 */
export function locate(ft: FieldText, start: number, end: number, expected: string): WordAtCaret | null {
  if (ft.text.slice(start, end) !== expected) return null;
  if (!ft.pieces) return { word: expected, start, end };
  if (!ft.pieces.length) return null;
  const piece = pieceAt(ft.pieces, start);
  const s = start - piece.at;
  const e = end - piece.at;
  if (s >= 0 && e <= piece.node.data.length) return { word: expected, node: piece.node, start: s, end: e };
  // Across formatting: replaced as one Range, which takes the formatting where it starts.
  const range = rangeOf(ft, start, end);
  return range && range.toString() === expected ? { word: expected, start, end, range } : null;
}

/** A DOM range over `start`–`end`, which may cross nodes (for measuring). */
export function rangeOf(ft: FieldText, start: number, end: number): Range | null {
  if (!ft.pieces?.length) return null;
  const a = pieceAt(ft.pieces, start);
  const b = pieceAt(ft.pieces, Math.max(start, end - 1));
  const range = document.createRange();
  try {
    range.setStart(a.node, Math.min(start - a.at, a.node.data.length));
    range.setEnd(b.node, Math.min(end - b.at, b.node.data.length));
  } catch {
    return null;
  }
  return range;
}

/** The caret's offset in `ft.text`, when the selection is collapsed inside the Field. */
export function caretOffset(el: HTMLElement, ft: FieldText): number | null {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const { selectionStart: s, selectionEnd: e } = el;
    return s !== null && s === e ? s : null;
  }
  const drawn = drawnField(el);
  if (drawn) return drawn.caret();
  const sel = window.getSelection();
  if (!sel || !sel.isCollapsed || !sel.anchorNode || !ft.pieces) return null;
  const node = sel.anchorNode;
  if (node.nodeType !== Node.TEXT_NODE) return null;
  const piece = ft.pieces.find((p) => p.node === node);
  return piece ? piece.at + sel.anchorOffset : null;
}

/** Whether two words point at the same place in the page. */
export function sameTarget(a: WordAtCaret, b: WordAtCaret): boolean {
  if (a.range || b.range) {
    if (!a.range || !b.range) return false;
    return (
      a.range.compareBoundaryPoints(Range.START_TO_START, b.range) === 0 &&
      a.range.compareBoundaryPoints(Range.END_TO_END, b.range) === 0
    );
  }
  return a.node === b.node && a.start === b.start && a.end === b.end;
}
