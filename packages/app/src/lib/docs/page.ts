import type { Measure, Run } from "./drawing";

/**
 * Reading Google Docs' page: where it drew the text (its annotated canvas,
 * see drawing.ts), the caret, and how wide text is in the document's fonts.
 * What the text is comes from Docs itself (bridge.ts).
 */

/** The box the document scrolls in: the Field's element. */
export const EDITOR = ".kix-appview-editor";
/** The frame Docs types through, and the empty contenteditable inside it. */
export const TYPING_FRAME = "docs-texteventtarget-iframe";
/**
 * The stack of pages Docs draws the document on. Its own UI over the text
 * sits beside it in the editor: the comment and emoji pill by the selection
 * is a `.docs-bubble` (seen 2026-11-16).
 */
export const PAGES = ".kix-rotatingtilemanager";
/** One per page Docs has drawn, holding the page's text as SVG. Only there in annotated canvas mode. */
export const PAGE_TEXT = ".kix-canvas-tile-text";

/** A viewport point as the Field's own coordinates (from its border-box corner, unscrolled), and back. */
export function fieldOrigin(editor: HTMLElement): { x: number; y: number } {
  const r = editor.getBoundingClientRect();
  return { x: r.left - editor.scrollLeft, y: r.top - editor.scrollTop };
}

/** Every piece of text Docs has drawn, in reading order, in the Field's coordinates. */
export function readRuns(editor: HTMLElement): Run[] {
  const origin = fieldOrigin(editor);
  // Docs reuses page elements as the document scrolls, so their order in the DOM isn't the pages' order.
  const pages = [...editor.querySelectorAll(PAGE_TEXT)]
    .map((page) => ({ page, box: page.getBoundingClientRect() }))
    .sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left);
  const runs: Run[] = [];
  const paragraphs = new Map<Element, number>();
  for (const { page } of pages) {
    for (const rect of page.querySelectorAll("rect[aria-label]")) {
      const text = rect.getAttribute("aria-label") ?? "";
      const holder = rect.closest('g[role="paragraph"]') ?? rect.parentElement ?? rect;
      let para = paragraphs.get(holder);
      if (para === undefined) paragraphs.set(holder, (para = paragraphs.size));
      const box = rect.getBoundingClientRect();
      if (!text || !box.width) continue;
      runs.push({
        text,
        font: rect.getAttribute("data-font-css") ?? "",
        left: box.left - origin.x,
        top: box.top - origin.y,
        width: box.width,
        height: box.height,
        para,
        body: (holder.getAttribute("data-section-type") ?? "body") === "body",
      });
    }
  }
  return runs;
}

/** The writer's own caret (collaborators have theirs), and whether Docs shows it. */
export function caretOf(editor: HTMLElement): { box: DOMRect; shown: boolean } | null {
  const caret = editor.querySelector("#kix-current-user-cursor-caret");
  const cursor = caret?.parentElement;
  if (!caret || !cursor) return null;
  // Docs hides the caret (inline opacity 0) while text is selected; its blink is a CSS animation.
  return { box: caret.getBoundingClientRect(), shown: cursor.style.opacity !== "0" };
}

/** Text widths in the document's fonts, which the page has loaded for its canvas. Remembered: a line is measured many times. */
export function textMeasure(): Measure {
  const ctx = document.createElement("canvas").getContext("2d");
  const widths = new Map<string, number>();
  return (font, text) => {
    if (!ctx) return text.length;
    const key = `${font}\n${text}`;
    let width = widths.get(key);
    if (width === undefined) {
      if (widths.size > 4000) widths.clear();
      if (ctx.font !== font) ctx.font = font;
      width = ctx.measureText(text).width;
      widths.set(key, width);
    }
    return width;
  };
}

/** What a change in the editor's DOM means for the Field. */
export function readMutations(records: MutationRecord[]): { redrawn: boolean; moved: boolean; caret: boolean } {
  const seen = { redrawn: false, moved: false, caret: false };
  const holdsText = (n: Node) => n instanceof Element && (n.matches(PAGE_TEXT) || !!n.querySelector(PAGE_TEXT));
  for (const r of records) {
    const target = r.target as Element;
    if (r.type === "attributes" && r.attributeName === "style") {
      const name = typeof target.className === "string" ? target.className : "";
      if (name.includes("kix-cursor")) seen.caret = true;
      // The boxes Docs centres and stacks its pages with: the text moves, though it reads the same.
      else if (name.includes("kix-rotatingtilemanager") || name.includes("kix-page-paginated")) seen.moved = true;
    } else if (target.closest(PAGE_TEXT)) seen.redrawn = true;
    else if (r.type === "childList" && [...r.addedNodes, ...r.removedNodes].some(holdsText)) seen.redrawn = true;
  }
  return seen;
}
