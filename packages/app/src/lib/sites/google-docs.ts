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
 * Tested 2026-11-13 in Chrome, in a document the writer can edit:
 * - Reading: the text, the caret and the selection come from Docs; where a
 *   word sits comes from its drawing, which it renews 0.6 to 1 s after the
 *   last key. Candidates, Marks and Snippets work from these. A Mark on the
 *   line being typed in can come that much late.
 * - Writing is a paste into the typing box, as plain text: a picked
 *   Candidate, a Mark's fix, a Rewrite. With nothing selected a Rewrite takes
 *   the caret's paragraph, since "the whole Field" would be the whole document.
 * - Keys are pressed in the typing frame, so the Island listens there. One it
 *   takes (Tab, Enter, a digit, Esc) never reaches Docs.
 *
 * Not tested: Firefox; a document open only to view or to suggest; tables.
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
