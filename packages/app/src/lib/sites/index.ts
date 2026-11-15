import { figma } from "./figma";
import { gmail } from "./gmail";
import { googleDocs } from "./google-docs";
import { googleSheets } from "./google-sheets";
import { googleSlides } from "./google-slides";
import { outlook } from "./outlook";
import { stayOff } from "./stay-off";
import type { SiteRule } from "./types";
import { wordOnline } from "./word-online";

export type { SiteRule } from "./types";

/** Every site rule. Add a site by adding its file and listing it here. */
const RULES: SiteRule[] = [googleDocs, googleSlides, googleSheets, figma, wordOnline, gmail, outlook, stayOff];

/**
 * The page's address. An about:blank or srcdoc frame (editors like TinyMCE type
 * in one) has no address of its own: it belongs to the page that made it, so
 * site rules and "Off on this site" follow that page.
 */
export function pageHref(): string {
  let win: Window = window;
  try {
    // Same origin as its parent (that's what about:blank inherits), so readable.
    while (win.location.protocol === "about:" && win.parent !== win) win = win.parent;
    return win.location.href;
  } catch {
    return window.origin === "null" ? location.href : window.origin;
  }
}

/** The site's host name, the key "Off on this site" is stored under. */
export function pageHost(): string {
  try {
    return new URL(pageHref()).hostname;
  } catch {
    return location.hostname;
  }
}

/** The rule for this page, if it needs one. */
export function siteRule(href: string = pageHref()): SiteRule | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  return RULES.find((rule) => rule.matches(url)) ?? null;
}
