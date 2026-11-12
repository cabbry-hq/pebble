import type { SiteRule } from "./types";

/**
 * Word on the web (the editing frame on word-edit.officeapps.live.com) keeps
 * its own caret and ignores selections set by script. Tested 2026-11-05: a
 * pick inserted the correction at the start of the paragraph (insertText) or
 * at the end (paste), never in place. Word has its own spellchecker; stay off.
 */
export const wordOnline: SiteRule = {
  id: "word-online",
  matches: (url) => url.hostname.endsWith(".officeapps.live.com") && /\/we\/wordeditorframe/i.test(url.pathname),
  off: true,
};
