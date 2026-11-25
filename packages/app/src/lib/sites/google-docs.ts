import { docsField } from "@/lib/docs/field";
import { TYPING_FRAME } from "@/lib/docs/page";
import type { SiteRule } from "./types";

/**
 * Google Docs draws the document on a canvas and types through a hidden,
 * always-empty contenteditable in an about:blank iframe, so no element holds
 * the words or the caret. Docs itself gives them to an extension that asks
 * before it boots (src/lib/docs/): the document is a Field of its own kind,
 * made by `field`.
 *
 * Tested 2026-11-13 and 14 in Chrome, in a document the writer can edit:
 * - Reading: the text, the caret and the selection come from Docs; where a
 *   word sits comes from its drawing, which it renews 0.6 to 1 s after the
 *   last key. Candidates, Marks and Snippets work from these. A Mark on the
 *   line being typed in can come that much late.
 * - Writing is a paste into the typing box, as plain text: a picked
 *   Candidate, a Mark's fix, a Rewrite. With nothing selected a Rewrite takes
 *   the caret's paragraph, since "the whole Field" would be the whole document.
 *   One undo takes a written change back.
 * - Docs selects only inside the part of the document the caret is in (the
 *   body, or a header), so that is all Pebble can write to: Marks
 *   show in that part alone, and move with the caret into a header and back.
 * - Keys are pressed in the typing frame, so the Island listens there. One it
 *   takes (Tab, Enter, a digit, Esc) never reaches Docs.
 * - Docs keeps its own spelling help: its red underlines sit under Pebble's
 *   Marks, and its autocorrect can change a word on the space after it.
 * - Docs' own UI over the text hides the Marks under it (seen 2026-11-16:
 *   the comment and emoji pill by a selection, which sits on the next line):
 *   the Field says its pages are the drawing (`drawsAt`), see marks/covers.ts.
 *
 * Not tested: Firefox; a document open only to view or to suggest; tables;
 * footers and footnotes.
 * The title and the comment boxes are ordinary fields. Slides and Sheets
 * have rules of their own.
 */
export const googleDocs: SiteRule = {
  id: "google-docs",
  matches: (url) => url.hostname === "docs.google.com" && url.pathname.startsWith("/document/"),
  field: docsField,
  // The typing box itself is always empty: nothing to help with in it.
  ignore: (el) => !!el.ownerDocument.defaultView?.frameElement?.classList.contains(TYPING_FRAME),
};
