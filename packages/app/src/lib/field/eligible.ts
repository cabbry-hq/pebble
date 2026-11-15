import { noWritingIn } from "./labels";

// Which elements Pebble offers help in: plain text inputs, textareas and
// rich-text regions that hold writing. Never passwords, card numbers, one-time
// codes, code editors, searches, or boxes a site turned writing help off for.

const TEXT_INPUT_TYPES = new Set(["", "text"]);
const CODE_EDITOR = ".monaco-editor, .cm-editor, .CodeMirror, .ace_editor, [data-pebble-ignore]";
/** A site that turned Grammarly off for a box did it for a reason, usually a code or template box. */
const OPTED_OUT = '[data-gramm="false"], [data-gramm_editor="false"], [data-enable-grammarly="false"]';
/** A search, by its own role or its landmark's. */
const SEARCH = '[role="search"], [role="searchbox"]';

/** A site rule's own "leave this field alone" test (see src/lib/sites). */
let siteIgnores: ((el: HTMLElement) => boolean) | null = null;
export function setSiteIgnore(fn: ((el: HTMLElement) => boolean) | undefined) {
  siteIgnores = fn ?? null;
}

/** The text of the elements an `aria-labelledby` names. */
function labelledBy(el: HTMLElement): string[] {
  const ids = el.getAttribute("aria-labelledby")?.split(/\s+/) ?? [];
  return ids.map((id) => el.ownerDocument.getElementById(id)?.textContent ?? "");
}

/** What a one-line box says it is for: its labels, placeholder, title and identifiers. */
function inputLabels(el: HTMLInputElement): string[] {
  const attrs = ["aria-label", "placeholder", "title", "name", "id", "autocomplete"];
  return [
    ...attrs.map((a) => el.getAttribute(a) ?? ""),
    ...[...(el.labels ?? [])].map((l) => l.textContent ?? ""),
    ...labelledBy(el),
  ];
}

export function isEligible(el: Element | null): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  if (siteIgnores?.(el)) return false;
  if (el.closest(CODE_EDITOR) || el.closest(OPTED_OUT) || el.closest(SEARCH)) return false;
  // A search with suggestions (Google's own box is a combobox textarea).
  if (el.getAttribute("role") === "combobox" && el.hasAttribute("aria-autocomplete")) return false;
  const autocomplete = (el.getAttribute("autocomplete") ?? "").toLowerCase();
  if (/cc-|one-time-code|password/.test(autocomplete)) return false;
  if (el instanceof HTMLInputElement) {
    if (!TEXT_INPUT_TYPES.has(el.type.toLowerCase()) || el.readOnly || el.disabled) return false;
    return !noWritingIn(inputLabels(el)) && !rightToLeft(el);
  }
  if (el instanceof HTMLTextAreaElement) {
    if (el.readOnly || el.disabled || el.classList.contains("ace_text-input")) return false;
  } else if (!el.isContentEditable) return false;
  return !rightToLeft(el);
}

/** Pebble's words and grammar are English, and its Marks are laid out left to right. */
function rightToLeft(el: HTMLElement) {
  return getComputedStyle(el).direction === "rtl";
}
