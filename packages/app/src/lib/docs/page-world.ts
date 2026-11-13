import { DOCS_CALL, DOCS_REPLY, type DocsCall, type DocsReply } from "./wire";

/**
 * Pebble's script in the Google Docs page's own world, run before Docs
 * starts. Docs draws its document on a canvas; for an extension that asks,
 * it also keeps the text where a script can read it (tested 2026-11-13):
 *
 * - `_docs_annotate_canvas_by_ext`, set to the extension's id before Docs
 *   boots, makes it lay an invisible SVG over each page with the text and
 *   box of every piece of a line (read in page.ts).
 * - `_docs_annotate_getAnnotatedText(id)` then resolves to the document
 *   itself: its whole text, the selection as offsets into it, and a way to
 *   select by offsets.
 *
 * Neither name is documented. Docs took any id on the day it was tested;
 * Pebble gives its own.
 */

/** The document, as Docs hands it to an extension. */
interface AnnotatedText {
  getText(): string;
  getSelection(): { start: number; end: number }[] | undefined;
  setSelection(start: number, end: number): void;
}

interface DocsPage {
  _docs_annotate_canvas_by_ext?: string;
  _docs_annotate_getAnnotatedText?: (id: string) => Promise<AnnotatedText | undefined>;
}

/** Ask Docs to annotate its canvas, and answer the content script's questions about the document. */
export function installDocsBridge(id: string): void {
  const page = window as unknown as DocsPage;
  try {
    page._docs_annotate_canvas_by_ext = id;
  } catch {
    // Another extension locked the name with its own id: Docs annotates for it, and answers Pebble too.
  }

  let doc: AnnotatedText | null = null;
  let asking = false;
  /** Docs makes the function while it boots, and resolves it once the document is loaded. */
  const ask = () => {
    const get = page._docs_annotate_getAnnotatedText;
    if (doc || asking || typeof get !== "function") return;
    asking = true;
    void Promise.resolve()
      .then(() => get(id))
      .then(
        (found) => (doc = found ?? null),
        () => {},
      )
      .finally(() => (asking = false));
  };

  let text = "";
  let v = 0;
  const answer = (call: DocsCall): DocsReply => {
    if (!doc) return null;
    if (call.select) doc.setSelection(call.select.start, call.select.end);
    const now = doc.getText();
    if (now !== text) {
      text = now;
      v++;
    }
    const selected = doc.getSelection() ?? [];
    const selection = selected.length === 1 ? { start: selected[0].start, end: selected[0].end } : null;
    return { v, selection, ...(call.have !== v && { text }) };
  };

  document.addEventListener(DOCS_CALL, (e) => {
    // One answer per question, should this script ever be in the page twice.
    e.stopImmediatePropagation();
    ask();
    let reply: DocsReply = null;
    try {
      reply = answer(JSON.parse((e as CustomEvent<string>).detail) as DocsCall);
    } catch {
      // Docs changed under us: no answer, and Pebble stays out of the document.
    }
    document.dispatchEvent(new CustomEvent(DOCS_REPLY, { detail: JSON.stringify(reply) }));
  });
}
