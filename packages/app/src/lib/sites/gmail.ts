import type { SiteRule } from "./types";

/**
 * Gmail's compose box holds the reply, the writer's signature and, once
 * "Show trimmed content" is opened, the quoted thread. Only the reply is the
 * writer's to check and rewrite. Class names from Gmail's own compose markup
 * (its signature block and the quote it adds on reply and forward).
 */
export const gmail: SiteRule = {
  id: "gmail",
  matches: (url) => url.hostname === "mail.google.com",
  skip: ".gmail_quote, .gmail_attr, .gmail_signature, .gmail_signature_prefix, [data-smartmail=gmail_signature]",
};
