import { rangeCaretRect, rangeWordRect, textControlCaretRect, type CaretRect } from "./caret";

/** The word just before a collapsed caret, and where it sits in the Field. */
export interface WordAtCaret {
  word: string;
  /** Text control offsets, or the text node holding the word. */
  node?: Text;
  start: number;
  end: number;
  /** Rich text, a Mark spanning formatting (`for all <b>intensive</b> purposes`): the nodes it covers. */
  range?: Range;
}

/** What a request rewrites: the selection, or the whole Field. */
export interface TargetText {
  text: string;
  whole: boolean;
  /** Text control offsets. */
  start?: number;
  end?: number;
  /** Rich text selection. */
  range?: Range;
  /** Where the caret was when the request started (Insert mode puts the Rewrite here). */
  caret?: number;
  caretRange?: Range;
}

export interface Field {
  el: HTMLElement;
  wordAtCaret(): WordAtCaret | null;
  /** Bottom-left of the word's first letter, for anchoring the Island. */
  wordRect(word: WordAtCaret): CaretRect | null;
  caretRect(): CaretRect | null;
  /** True when the word is still in place (the page may have changed the text since). */
  stillHas(word: WordAtCaret): boolean;
  replaceWord(word: WordAtCaret, text: string): void;
  /** The selection, else the whole Field (possibly empty). */
  captureTarget(): TargetText | null;
  /**
   * Write `text` over the target. Returns where it now sits, so a later
   * Rewrite can be swapped in for it, or null when that can't be tracked.
   */
  replaceTarget(target: TargetText, text: string): TargetText | null;
  /** False once the target's text has changed (typed over while the AI was writing). */
  targetIntact(target: TargetText): boolean;
  /**
   * Insert mode: put `text` at the caret saved with the target, keeping the
   * original. Returns where it now sits, like `replaceTarget`.
   */
  insertAtCaret(target: TargetText, text: string): TargetText | null;
  /** Remember the caret and selection before focus leaves for the Composer. */
  saveSelection(): () => void;
}

const WORD_CHAR = /[\p{L}\p{M}'’]/u;
const TEXT_INPUT_TYPES = new Set(["", "text", "search"]);
const CODE_EDITOR = ".monaco-editor, .cm-editor, .CodeMirror, .ace_editor, [data-pebble-ignore]";

/**
 * Whether we offer help in this element: plain text inputs, textareas and
 * rich-text regions. Never passwords, card numbers, one-time codes, or code editors.
 */
/** A site rule's own "leave this field alone" test (see src/lib/sites). */
let siteIgnores: ((el: HTMLElement) => boolean) | null = null;
export function setSiteIgnore(fn: ((el: HTMLElement) => boolean) | undefined) {
  siteIgnores = fn ?? null;
}

export function isEligible(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (siteIgnores?.(el)) return false;
  if (el.closest(CODE_EDITOR)) return false;
  const autocomplete = (el.getAttribute("autocomplete") ?? "").toLowerCase();
  if (/cc-|one-time-code|password/.test(autocomplete)) return false;
  if (el instanceof HTMLInputElement) {
    return TEXT_INPUT_TYPES.has(el.type.toLowerCase()) && !el.readOnly && !el.disabled;
  }
  if (el instanceof HTMLTextAreaElement) {
    return !el.readOnly && !el.disabled && !el.classList.contains("ace_text-input");
  }
  return el.isContentEditable;
}

/** The editable element focus is really in, looking through open shadow roots. */
export function focusedEditable(): HTMLElement | null {
  let active: Element | null = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  if (!active) return null;
  if (active instanceof HTMLElement && active.isContentEditable) {
    // The editing host, not an inner element.
    let host: HTMLElement = active;
    while (host.parentElement?.isContentEditable) host = host.parentElement;
    return isEligible(host) ? host : null;
  }
  return isEligible(active) ? active : null;
}

/** Insert text as if typed: keeps the page's undo stack and its input events. */
function insertText(text: string): boolean {
  try {
    return document.execCommand("insertText", false, text);
  } catch {
    return false;
  }
}

/** Text compared without the whitespace editors add or drop around paragraphs. */
const squash = (t: string) => t.replace(/\s+/g, " ").trim();

function wordBefore(text: string, caret: number): { start: number; word: string } | null {
  if (caret < text.length && WORD_CHAR.test(text[caret])) return null; // mid-word
  let start = caret;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start--;
  while (start < caret && /['’]/.test(text[start])) start++;
  if (start === caret) return null;
  return { start, word: text.slice(start, caret) };
}

class TextControlField implements Field {
  constructor(readonly el: HTMLInputElement | HTMLTextAreaElement) {}

  wordAtCaret(): WordAtCaret | null {
    const { selectionStart: s, selectionEnd: e, value } = this.el;
    if (s === null || s !== e) return null;
    const hit = wordBefore(value, s);
    return hit ? { word: hit.word, start: hit.start, end: s } : null;
  }

  wordRect(word: WordAtCaret) {
    return textControlCaretRect(this.el, word.start);
  }

  caretRect() {
    return textControlCaretRect(this.el, this.el.selectionEnd ?? this.el.value.length);
  }

  stillHas(word: WordAtCaret) {
    return this.el.value.slice(word.start, word.end) === word.word;
  }

  private replace(start: number, end: number, text: string) {
    this.el.focus();
    this.el.setSelectionRange(start, end);
    if (insertText(text)) return;
    this.el.setRangeText(text, start, end, "end");
    this.el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertReplacementText", data: text }));
  }

  replaceWord(word: WordAtCaret, text: string) {
    if (this.stillHas(word)) this.replace(word.start, word.end, text);
  }

  captureTarget(): TargetText | null {
    const { selectionStart: s, selectionEnd: e, value } = this.el;
    if (s !== null && e !== null && s !== e) {
      return { text: value.slice(s, e), whole: false, start: s, end: e, caret: e };
    }
    // An empty box is still a target: the AI can write into it from an Instruction.
    return { text: value, whole: true, start: 0, end: value.length, caret: e ?? value.length };
  }

  insertAtCaret(target: TargetText, text: string) {
    const at = Math.min(target.caret ?? this.el.value.length, this.el.value.length);
    const before = this.el.value[at - 1];
    // Keep a word gap from what's already there.
    const gap = before && !/\s/.test(before) && !/^\s/.test(text) ? " " : "";
    this.replace(at, at, gap + text);
    return this.placed(at + gap.length, text, false);
  }

  /** `text` as a target where it was just written, if the page kept it as written. */
  private placed(start: number, text: string, whole: boolean): TargetText | null {
    const end = start + text.length;
    if (this.el.value.slice(start, end) !== text) return null;
    return { text, whole, start, end, caret: end };
  }

  targetIntact(target: TargetText) {
    const { value } = this.el;
    return target.whole ? value === target.text : value.slice(target.start, target.end) === target.text;
  }

  replaceTarget(target: TargetText, text: string) {
    const start = target.whole ? 0 : target.start!;
    const end = target.whole ? this.el.value.length : target.end!;
    this.replace(start, end, text);
    return this.placed(start, text, target.whole);
  }

  saveSelection() {
    const { selectionStart: s, selectionEnd: e, selectionDirection: d } = this.el;
    return () => {
      this.el.focus({ preventScroll: true });
      if (s !== null && e !== null) this.el.setSelectionRange(s, e, d ?? undefined);
    };
  }
}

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

class RichTextField implements Field {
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
    // Typing over the selection works in ProseMirror, Lexical, Slate, Draft.js
    // and plain contenteditable.
    insertText(text);
    // Some editors (CKEditor 5) accept the command and then ignore it, keeping
    // their own model. If the text is exactly as it was a moment later, select
    // the word again and paste the correction, which those editors do handle.
    // (Checking only for the word isn't enough: a Completion keeps it as its
    // prefix, `bec` → `because`, and would be written twice.)
    setTimeout(() => {
      if (!this.stillHas(word) || node.textContent !== before) return;
      selectWord();
      setTimeout(() => this.write(text), 0);
    }, 40);
  }

  captureTarget(): TargetText | null {
    const sel = this.selection();
    const caretRange = sel?.getRangeAt(0).cloneRange();
    caretRange?.collapse(false);
    if (sel && !sel.isCollapsed) {
      return { text: sel.toString(), whole: false, range: sel.getRangeAt(0).cloneRange(), caretRange };
    }
    // An empty box is still a target: the AI can write into it from an Instruction.
    return { text: this.el.innerText, whole: true, caretRange };
  }

  targetIntact(target: TargetText) {
    // A selection's Range follows edits inside it, so its text shows any typing there.
    const now = target.whole || !target.range ? this.el.innerText : target.range.toString();
    return squash(now) === squash(target.text);
  }

  insertAtCaret(target: TargetText, text: string) {
    this.el.focus({ preventScroll: true });
    const range = target.caretRange ?? document.createRange();
    if (!target.caretRange) {
      range.selectNodeContents(this.el);
      range.collapse(false);
    }
    this.select(range);
    insertText(` ${text}`.replace(/^ (\s)/, "$1"));
    // Where it went inside the editor's own nodes can't be followed.
    return null;
  }

  replaceTarget(target: TargetText, text: string) {
    this.el.focus({ preventScroll: true });
    const range = target.range ?? document.createRange();
    if (!target.range) range.selectNodeContents(this.el);
    this.select(range);
    // Editors (ProseMirror, Lexical, Slate) learn about a new selection from the
    // async selectionchange event. Writing immediately would land at their old
    // caret (appending instead of replacing), so give them a turn first.
    setTimeout(() => {
      this.write(text);
      if (!target.whole) return;
      // Then make sure the box holds only the Rewrite; Lexical renders a tick later.
      setTimeout(() => {
        if (squash(this.el.innerText) === squash(text)) return;
        this.el.focus({ preventScroll: true });
        document.execCommand("selectAll");
        insertText(text);
      }, 30);
    }, 0);
    // The whole box can be written over again; a part of it can't be followed.
    return target.whole ? { text, whole: true } : null;
  }

  /**
   * Rich editors rebuild paragraphs from a paste; a plain contenteditable
   * ignores a synthetic one (not cancelled), so fall back to typing it.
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

export function fieldFor(el: HTMLElement): Field {
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return new TextControlField(el);
  return new RichTextField(el);
}
