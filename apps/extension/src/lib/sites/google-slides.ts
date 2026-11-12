import type { SiteRule } from "./types";

/**
 * Google Slides edits slide text the same way Docs does: through a hidden,
 * empty iframe input, with the text drawn elsewhere. Tested 2026-11-05: no
 * readable word or caret. Off.
 */
export const googleSlides: SiteRule = {
  id: "google-slides",
  matches: (url) => url.hostname === "docs.google.com" && url.pathname.startsWith("/presentation/"),
  off: true,
};
