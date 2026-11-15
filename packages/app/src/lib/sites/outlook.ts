import type { SiteRule } from "./types";

/**
 * Outlook on the web puts the writer's signature in `#Signature` and the
 * quoted message after a `#appendonsend` marker (with its "From:" header in
 * `#divRplyFwdMsg`); older replies quote with a left-bordered blockquote.
 * Only the reply is the writer's to check and rewrite.
 *
 * Its own checker (Microsoft Editor) underlines through the CSS Custom
 * Highlight API, named highlights styled by a stylesheet it adds: hidden while
 * Pebble Marks the box. (Seen in Outlook on the web, November 2026.)
 */
export const outlook: SiteRule = {
  id: "outlook",
  matches: (url) =>
    ["outlook.office.com", "outlook.office365.com", "outlook.live.com", "outlook.cloud.microsoft"].includes(
      url.hostname,
    ),
  quiet: [
    "SpellingSquiggle-ms-editor",
    "SpellingSquiggle-ms-editor-hl",
    "GrammarSquiggle-ms-editor",
    "GrammarSquiggle-ms-editor-hl",
    "AdvancedSquiggle-ms-editor",
    "AdvancedSquiggle-ms-editor-hl",
  ]
    .map(
      (name) => `::highlight(${name}) { text-decoration: none !important; background-color: transparent !important; }`,
    )
    .join("\n"),
  skip: '#Signature, [id^="Signature_"], #appendonsend, #appendonsend ~ *, #divRplyFwdMsg, blockquote[style*="border-left"]',
};
