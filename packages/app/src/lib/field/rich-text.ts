import { readFieldText } from "@/lib/marks/text";
import { writeAround } from "./around";
import { rangeCaretRect, rangeWordRect } from "./caret";
import { shownText } from "./chips";
import { writeWhenComposed } from "./composition";
import { guardEdgeSpaces, isCkEditor5 } from "./edge-spaces";
import { gapAfter, insertText, squash, WORD_CHAR, wordBefore } from "./edit";
import type { Field, TargetText, WordAtCaret } from "./field";
import { trailingSkip } from "./skip";

/**
 * How long an editor gets to learn a new selection before a write. They learn
 * it from the async selectionchange event, some through a debounce and a
 * throttle (Slate's is 100ms, for a build that ignores `slateInput`); a paste
 * sooner lands at their old caret, beside the text it was meant to replace.
 */
const SELECTION_SYNC_MS = 120;
/** How often a whole-box write is checked while the editor renders it, and for how long. */
const SETTLE_POLL_MS = 30;
const SETTLE_MAX_MS = 900;
/** Past a Correction's paste fallback (40 ms) and the editor's render of it. */
const CARET_AFTER_MS = 150;

/** Inline boxes join the text around them into one line; anything else breaks it. */
function breaksLine(el: Element): boolean {
  if (el.tagName === "BR" || el.tagName === "IMG") return true;
  const display = getComputedStyle(el).display;
  return display !== "inline" && display !== "contents";
}

/**
 * The character touching `node` on one side (-1 before, 1 after) within the
 * same line of `host`, or "" at a line break or the edge of the host.
 */
function neighbourChar(host: HTMLElement, node: Node, dir: -1 | 1): string {
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  walker.currentNode = node;
  for (
    let n = dir < 0 ? walker.previousNode() : walker.nextNode();
    n;
    n = dir < 0 ? walker.previousNode() : walker.nextNode()
  ) {
    if (n instanceof Element) {
      if (breaksLine(n)) return "";
      continue;
    }
    const t = n.textContent ?? "";
    if (t) return dir < 0 ? t[t.length - 1] : t[0];
  }
  return "";
}

/**
 * Each box's latest write. A write waits for the editor to learn the
 * selection, and a whole-box one is checked for a while after; a newer
 * write (the next Rewrite swapped in) supersedes both, so the older never
 * lands beside it or writes itself back over it.
 */
const latestWrite = new WeakMap<HTMLElement, number>();

/**
 * Slate (Discord) edits only through its own `beforeinput` handler. The
 * browser fires none for execCommand, so typed text goes in behind its model
 * (the next keystroke puts the old text back), and it learns a new selection
 * only after a debounce and a 100ms throttle. A `beforeinput` of our own,
 * like the one the browser sends for its own spelling fixes, makes Slate
 * write the text itself, paragraphs and all, over the range the event names:
 * Discord's build doesn't read the selection first, and without that range
 * writes at the caret it knew, beside the word. False when the box isn't
 * Slate or it left the event alone.
 */
function slateInput(el: HTMLElement, text: string): boolean {
  if (!el.closest("[data-slate-editor]")) return false;
  const data = new DataTransfer();
  data.setData("text/plain", text);
  const sel = el.ownerDocument.getSelection();
  const range = sel?.rangeCount ? sel.getRangeAt(0) : null;
  const input = new InputEvent("beforeinput", {
    inputType: "insertReplacementText",
    dataTransfer: data,
    targetRanges: range ? [new StaticRange(range)] : [],
    bubbles: true,
    cancelable: true,
  });
  return !el.dispatchEvent(input);
}

/** The whole box as a Range: all of it but a quote or signature at its end (see ./skip.ts). */
function wholeRange(host: HTMLElement): Range {
  const range = document.createRange();
  range.selectNodeContents(host);
  const tail = trailingSkip(host);
  if (tail) range.setEndBefore(tail);
  return range;
}

/** The whole box's text, without a quote or signature at its end. */
function wholeText(host: HTMLElement): string {
  const tail = trailingSkip(host);
  if (!tail) return host.innerText;
  const { text, objects = [] } = readFieldText(host, tail);
  let i = 0;
  return text.replace(/\uFFFC/g, () => shownText(objects[i++]));
}

export class RichTextField implements Field {
  constructor(readonly el: HTMLElement) {}

  private selection(): Selection | null {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !this.el.contains(sel.anchorNode)) return null;
    return sel;
  }

  wordAtCaret(): WordAtCaret | null {
    const sel = this.selection();
    if (!sel || !sel.isCollapsed) return null;
    const node = sel.anchorNode;
    if (!node || node.nodeType !== Node.TEXT_NODE) return null;
    const text = node.textContent ?? "";
    const hit = wordBefore(text, sel.anchorOffset);
    if (!hit) return null;
    // A word split across formatting (`be<b>cuase</b>`): we only see one part,
    // and correcting that part alone would mangle it, so offer nothing.
    if (hit.start === 0 && WORD_CHAR.test(neighbourChar(this.el, node, -1))) return null;
    if (sel.anchorOffset === text.length && WORD_CHAR.test(neighbourChar(this.el, node, 1))) return null;
    return { word: hit.word, node: node as Text, start: hit.start, end: sel.anchorOffset };
  }

  wordRect(word: WordAtCaret) {
    if (word.range) return rangeCaretRect(word.range.startContainer, word.range.startOffset);
    return word.node ? rangeWordRect(word.node, word.start, word.end) : this.caretRect();
  }

  caretRect() {
    const sel = this.selection();
    if (!sel) {
      const box = this.el.getBoundingClientRect();
      return { left: box.left, top: box.top, height: 20 };
    }
    return rangeCaretRect(sel.focusNode!, sel.focusOffset);
  }

  stillHas(word: WordAtCaret) {
    // A Range follows edits around it, so its text shows whether the words are still there.
    if (word.range) return this.el.contains(word.range.commonAncestorContainer) && word.range.toString() === word.word;
    return !!word.node?.isConnected && word.node.textContent?.slice(word.start, word.end) === word.word;
  }

  private select(range: Range) {
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }

  replaceWord(word: WordAtCaret, text: string) {
    if (!this.stillHas(word) || !(word.node || word.range)) return;
    writeWhenComposed(
      () => this.writeWord(word, text),
      () => this.stillHas(word),
    );
  }

  private writeWord(word: WordAtCaret, text: string) {
    const selectWord = () => {
      this.el.focus({ preventScroll: true });
      const range = word.range?.cloneRange() ?? document.createRange();
      if (!word.range) {
        range.setStart(word.node!, word.start);
        range.setEnd(word.node!, word.end);
      }
      this.select(range);
    };
    const node = word.node ?? this.el;
    const before = node.textContent;
    selectWord();
    const startAt = this.offsetOf(this.selection()?.getRangeAt(0));
    if (startAt !== null) this.caretAfter(startAt, text);
    if (slateInput(this.el, text)) return;
    // Typing over the selection works in ProseMirror, Lexical, Draft.js and
    // plain contenteditable.
    insertText(text);
    // Some editors (CKEditor 5) accept the command and then ignore it, keeping
    // their own model. If the text is exactly as it was a moment later, select
    // the word again and paste the correction, which those editors do handle.
    // (Checking only for the word isn't enough: a Completion keeps it as its
    // prefix, `bec` → `because`, and would be written twice.)
    setTimeout(() => {
      if (!this.stillHas(word) || node.textContent !== before) return;
      selectWord();
      const range = this.selection()?.getRangeAt(0);
      // The paste would lose a space at either end of the text: take in the text beside it.
      const pasted = range && isCkEditor5(this.el) ? guardEdgeSpaces(this.el, range, text) : text;
      if (range && pasted !== text) this.select(range);
      setTimeout(() => this.write(pasted), 0);
    }, 40);
  }

  /** Where the start of `range` is, counted in the box's text, or null outside it. */
  private offsetOf(range: Range | undefined): number | null {
    if (!range || !this.el.contains(range.startContainer)) return null;
    const before = document.createRange();
    before.setStart(this.el, 0);
    before.setEnd(range.startContainer, range.startOffset);
    return before.toString().length;
  }

  /**
   * Once a Correction written at `at` has landed and the editor has rendered it,
   * leave the caret just after it. Draft.js (X) renders its own old selection back:
   * the caret where it was in the word before the word was selected.
   */
  private caretAfter(at: number, text: string) {
    setTimeout(() => {
      const range = this.selection()?.getRangeAt(0);
      const end = at + text.length;
      // Only a caret left inside the new word: one the writer has moved on since stays.
      const now = range?.collapsed ? this.offsetOf(range) : null;
      if (now === null || now < at || now >= end || this.el.textContent?.slice(at, end) !== text) return;
      const walker = document.createTreeWalker(this.el, NodeFilter.SHOW_TEXT);
      let seen = 0;
      for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
        if (seen + n.data.length >= end) {
          const caret = document.createRange();
          caret.setStart(n, end - seen);
          return this.select(caret);
        }
        seen += n.data.length;
      }
    }, CARET_AFTER_MS);
  }

  captureTarget(): TargetText | null {
    const sel = this.selection();
    const caretRange = sel?.getRangeAt(0).cloneRange();
    caretRange?.collapse(false);
    if (sel && !sel.isCollapsed) {
      return { text: sel.toString(), whole: false, range: sel.getRangeAt(0).cloneRange(), caretRange };
    }
    // An empty box is still a target: the AI can write into it from an Instruction.
    return { text: wholeText(this.el), whole: true, caretRange };
  }

  targetIntact(target: TargetText) {
    // A selection's Range follows edits inside it, so its text shows any typing there.
    const now = target.whole || !target.range ? wholeText(this.el) : target.range.toString();
    return squash(now) === squash(target.text);
  }

  insertAtCaret(target: TargetText, text: string) {
    const range = target.caretRange?.cloneRange() ?? wholeRange(this.el);
    if (!target.caretRange) range.collapse(false);
    // A Range follows edits around it, so it is still the place after a composition.
    writeWhenComposed(
      () => this.writeAt(range, gapAfter(this.charBefore(range), text) + text),
      () => this.el.contains(range.startContainer),
    );
    // Where it went inside the editor's own nodes can't be followed.
    return null;
  }

  /** The character just before `range` in the box, or "" at its start. */
  private charBefore(range: Range): string {
    try {
      const before = document.createRange();
      before.setStart(this.el, 0);
      before.setEnd(range.startContainer, range.startOffset);
      return before.toString().slice(-1);
    } catch {
      return "";
    }
  }

  replaceTarget(target: TargetText, text: string) {
    const write = () => {
      // A mention or chip in the box stays: only the words around it are written.
      const select = (r: Range) => this.select(r);
      if (target.whole && writeAround(this.el, text, (r, t, then) => this.writeAt(r, t, then), select)) return;
      const before = wholeText(this.el);
      const range = target.range ?? wholeRange(this.el);
      this.writeAt(range, text, (current) => target.whole && this.confirmWhole(before, text, current));
    };
    const now = writeWhenComposed(write, () => this.targetIntact(target));
    // The whole box can be written over again; a part of it can't be followed.
    return now && target.whole ? { text, whole: true } : null;
  }

  /**
   * Select `range` and write `text` over it, once the editor (ProseMirror,
   * Lexical, Slate, Draft.js) has had time to learn the selection.
   */
  private writeAt(at: Range, given: string, then?: (current: () => boolean) => void) {
    const id = (latestWrite.get(this.el) ?? 0) + 1;
    latestWrite.set(this.el, id);
    const current = () => latestWrite.get(this.el) === id;
    // CKEditor 5 would lose a space at either end of the paste: take in the text beside it.
    const range = at.cloneRange();
    const text = isCkEditor5(this.el) ? guardEdgeSpaces(this.el, range, given) : given;
    this.el.focus({ preventScroll: true });
    this.select(range);
    if (slateInput(this.el, text)) {
      then?.(current);
      return;
    }
    setTimeout(() => {
      if (!current()) return;
      this.write(text);
      then?.(current);
    }, SELECTION_SYNC_MS);
  }

  /**
   * After writing over the whole box, make sure the old text went. An editor
   * that missed the selection pastes at its old caret beside it, and one that
   * ignored the paste leaves the box as it was; either way, write once more.
   *
   * Editors render in their own time (Draft.js through React, later than 30ms
   * on a busy page like X; Lexical in a microtask), so the box is judged once
   * it has changed and settled. It is judged only by whether the old text is
   * still there, since editors show the Rewrite their own way (paragraph
   * spacing, list markers, emoji). Writing again over a box that has not
   * re-rendered, or typing over it, would edit the DOM behind Draft.js's and
   * Slate's backs: text doubled on screen, and the next keystroke lost.
   */
  private confirmWhole(before: string, text: string, current: () => boolean) {
    const old = squash(before);
    const want = squash(text);
    let last = old;
    let steady = 0;
    let waited = 0;
    const check = () => {
      if (!current()) return;
      const now = squash(wholeText(this.el));
      if (now === want) return;
      steady = now === last ? steady + 1 : 0;
      last = now;
      waited += SETTLE_POLL_MS;
      const settled = now !== old && steady >= 2;
      if (!settled && waited < SETTLE_MAX_MS) return void setTimeout(check, SETTLE_POLL_MS);
      const kept = old ? now.includes(old) : !now;
      if (kept) this.writeAt(wholeRange(this.el), text);
    };
    setTimeout(check, SETTLE_POLL_MS);
  }

  /**
   * Rich editors rebuild paragraphs from a paste; a plain contenteditable
   * ignores a synthetic one (not cancelled), so fall back to typing it.
   * Typing a Rewrite is only for that case: Draft.js lets the browser type it
   * and then can't reconcile its own nodes (React throws and the box goes
   * blank), and CKEditor 5 ignores it.
   */
  private write(text: string) {
    const data = new DataTransfer();
    data.setData("text/plain", text);
    const paste = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
    if (this.el.dispatchEvent(paste)) insertText(text);
  }

  saveSelection() {
    const sel = this.selection();
    const range = sel?.getRangeAt(0).cloneRange();
    return () => {
      this.el.focus({ preventScroll: true });
      if (range) this.select(range);
    };
  }
}
