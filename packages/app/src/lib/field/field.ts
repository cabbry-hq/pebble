import { textControlCaretRect, type CaretRect } from "./caret";
import { followCompositions, writeWhenComposed } from "./composition";
import { drawnField, siteField } from "./drawn";
import { gapAfter, insertText, wordBefore } from "./edit";
import { isEligible } from "./eligible";
import { RichTextField } from "./rich-text";

export { isEligible, setSiteIgnore } from "./eligible";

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

/** The editable element focus is really in, looking through open shadow roots. */
export function focusedEditable(): HTMLElement | null {
  // A site that draws its own text (Google Docs) has a Field no element stands for.
  const own = siteField();
  if (own) return own.el;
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
    if (!this.stillHas(word)) return;
    writeWhenComposed(
      () => this.replace(word.start, word.end, text),
      () => this.stillHas(word),
    );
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
    // Keep a word gap from what's already there.
    const gap = gapAfter(this.el.value[at - 1], text);
    const before = this.el.value.slice(0, at);
    const now = writeWhenComposed(
      () => this.replace(at, at, gap + text),
      () => this.el.value.slice(0, at) === before,
    );
    return now ? this.placed(at + gap.length, text, false) : null;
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
    const now = writeWhenComposed(
      () => this.replace(start, end, text),
      () => this.targetIntact(target),
    );
    return now ? this.placed(start, text, target.whole) : null;
  }

  saveSelection() {
    const { selectionStart: s, selectionEnd: e, selectionDirection: d } = this.el;
    return () => {
      this.el.focus({ preventScroll: true });
      if (s !== null && e !== null) this.el.setSelectionRange(s, e, d ?? undefined);
    };
  }
}

export function fieldFor(el: HTMLElement): Field {
  followCompositions();
  const drawn = drawnField(el);
  if (drawn) return drawn;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return new TextControlField(el);
  return new RichTextField(el);
}
