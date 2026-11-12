import type { SiteRule } from "./types";

/**
 * Google Docs draws the document on a canvas and types through a hidden,
 * always-empty contenteditable in an about:blank iframe. Tested 2026-11-05:
 * the word being typed and the caret position are not in the DOM, so there
 * is nothing to suggest for or replace. Stay out of the way entirely (Docs
 * also uses Alt shortcuts such as Alt+/ for its menu search).
 */
export const googleDocs: SiteRule = {
  id: "google-docs",
  matches: (url) => url.hostname === "docs.google.com" && url.pathname.startsWith("/document/"),
  off: true,
};
