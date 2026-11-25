import type { SiteRule } from "./types";

/**
 * Figma edits canvas text through an invisible 1px contenteditable
 * (.focus-target) that keeps stale text and is not the real text model.
 * Tested 2026-11-05: Candidates appeared, but a pick was applied twice
 * ("go becausebecause"). Leave that box alone; Figma's ordinary inputs
 * (comments, layer names, search) still get help.
 */
export const figma: SiteRule = {
  id: "figma",
  matches: (url) => url.hostname === "www.figma.com" || url.hostname === "figma.com",
  ignore: (field) => field.classList.contains("focus-target"),
};
