import { drawnField } from "@/lib/field/drawn";
import type { Field, WordAtCaret } from "@/lib/field/field";
import { langOf } from "@/lib/field/lang";
import { MAX_TARGET_CHARS } from "@/lib/messages";
import { SNIPPET_MARK } from "@/lib/snippets";
import type { ChargeKey } from "@/lib/storage";
import type { StyleChoice } from "./store";

export const isPrintable = (e: KeyboardEvent) => e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;

export function matchesChargeKey(e: KeyboardEvent, key: ChargeKey): boolean {
  if (key === "AltRight") return e.code === "AltRight";
  if (key === "Control") return e.key === "Control";
  return e.key === "Alt" || e.key === "AltGraph";
}

/** Only the Charge key itself may be down; Alt+Tab, Ctrl+C and friends are not a Charge. */
export function onlyChargeKeyHeld(e: KeyboardEvent, key: ChargeKey): boolean {
  if (key === "Control") return !e.altKey && !e.metaKey && !e.shiftKey;
  return !e.ctrlKey && !e.metaKey && !e.shiftKey;
}

/** Kept short: a note is one line of the Island. Without `n`, the length isn't known (the desktop reads only past the limit). */
export const TOO_LONG = (n?: number) =>
  n === undefined
    ? `Too long to rewrite. Select up to ${MAX_TARGET_CHARS.toLocaleString()} characters.`
    : `${n.toLocaleString()} characters is too long. Select up to ${MAX_TARGET_CHARS.toLocaleString()}.`;

/**
 * `;name` right before the caret, read on its own: Snippet names take digits,
 * which the spelling word at the caret leaves out. The mark counts only at the
 * start of a word (not in "a;b" or code), and the word covers it, so a Snippet
 * replaces both.
 */
export function snippetAtCaret(f: Field): WordAtCaret | null {
  let text: string;
  let caret: number;
  let node: Text | undefined;
  const drawn = drawnField(f.el);
  if (drawn) {
    const at = drawn.caret();
    if (at === null) return null;
    [text, caret] = [drawn.text(), at];
  } else if (f.el instanceof HTMLInputElement || f.el instanceof HTMLTextAreaElement) {
    const { selectionStart: s, selectionEnd: e } = f.el;
    if (s === null || s !== e) return null;
    [text, caret] = [f.el.value, s];
  } else {
    const sel = window.getSelection();
    const anchor = sel?.anchorNode;
    if (!sel?.isCollapsed || !anchor || anchor.nodeType !== Node.TEXT_NODE || !f.el.contains(anchor)) return null;
    [text, caret, node] = [anchor.textContent ?? "", sel.anchorOffset, anchor as Text];
  }
  if (caret < text.length && /[\p{L}\p{N}]/u.test(text[caret])) return null; // mid-name
  let start = caret;
  while (start > 0 && caret - start < 24 && /[\p{L}\p{N}]/u.test(text[start - 1])) start--;
  if (text[start - 1] !== SNIPPET_MARK) return null;
  const before = text[start - 2];
  if (before && !/[\s([{"'“‘]/u.test(before)) return null;
  return { word: text.slice(start - 1, caret), start: start - 1, end: caret, ...(node && { node }) };
}

/** The language the Field is written in, as the page marks it ("fr", "pt-BR"). */
export function fieldLang(el: HTMLElement): string | undefined {
  return langOf(el) || document.documentElement.lang || undefined;
}

/** Fields with their own dropdown of suggestions under them. */
export function hasOwnSuggestions(el: HTMLElement | null): boolean {
  if (!el) return false;
  return (
    el.getAttribute("role") === "combobox" ||
    (el.getAttribute("aria-autocomplete") ?? "none") !== "none" ||
    el.hasAttribute("list")
  );
}

/** What the page is, for the model: its title and site. */
export function pageContext(): string {
  return `${document.title} (${location.hostname})`;
}

/** A Style as the Composer lists it. A name of only spaces reads as no name. */
export function styleChoice(st: StyleChoice): StyleChoice {
  return { id: st.id, name: st.name.trim() || "Untitled" };
}
