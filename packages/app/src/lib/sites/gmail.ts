import type { SiteRule } from "./types";

/**
 * Gmail's compose box holds the reply, the writer's signature and, once
 * "Show trimmed content" is opened, the quoted thread. Only the reply is the
 * writer's to check and rewrite. Class names from Gmail's own compose markup
 * (its signature block and the quote it adds on reply and forward).
 *
 * With its spelling and grammar suggestions on, Gmail wraps each word it
 * flags in a `.ng` span drawn with a dotted border (a colour per kind) or a
 * squiggle image, and a highlight while its card is open: hidden while Pebble
 * Marks the box. (Seen in Gmail's own stylesheet, November 2026.)
 */
export const gmail: SiteRule = {
  id: "gmail",
  matches: (url) => url.hostname === "mail.google.com",
  skip: ".gmail_quote, .gmail_attr, .gmail_signature, .gmail_signature_prefix, [data-smartmail=gmail_signature]",
  quiet: "[contenteditable] .ng { border-bottom: none !important; background-image: none !important; }",
};
