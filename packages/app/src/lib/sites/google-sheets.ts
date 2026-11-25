import type { SiteRule } from "./types";

/**
 * Google Sheets edits a cell in a real contenteditable (#waffle-rich-text-editor),
 * so Candidates work. But Tab commits the cell and moves right, and Esc
 * cancels the edit; tested 2026-11-05, Pick Mode was taking Tab. Keep the
 * Island for clicking, leave the keys to Sheets.
 */
export const googleSheets: SiteRule = {
  id: "google-sheets",
  matches: (url) => url.hostname === "docs.google.com" && url.pathname.startsWith("/spreadsheets/"),
  noKeys: true,
};
