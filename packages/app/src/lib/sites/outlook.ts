import type { SiteRule } from "./types";

/**
 * Outlook on the web puts the writer's signature in `#Signature` and the
 * quoted message after a `#appendonsend` marker (with its "From:" header in
 * `#divRplyFwdMsg`); older replies quote with a left-bordered blockquote.
 * Only the reply is the writer's to check and rewrite.
 */
export const outlook: SiteRule = {
  id: "outlook",
  matches: (url) =>
    ["outlook.office.com", "outlook.office365.com", "outlook.live.com", "outlook.cloud.microsoft"].includes(
      url.hostname,
    ),
  skip: '#Signature, [id^="Signature_"], #appendonsend, #appendonsend ~ *, #divRplyFwdMsg, blockquote[style*="border-left"]',
};
