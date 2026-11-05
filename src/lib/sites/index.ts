import { figma } from "./figma";
import { googleDocs } from "./google-docs";
import { googleSheets } from "./google-sheets";
import { googleSlides } from "./google-slides";
import type { SiteRule } from "./types";
import { wordOnline } from "./word-online";

export type { SiteRule } from "./types";

/** Every site rule. Add a site by adding its file and listing it here. */
const RULES: SiteRule[] = [googleDocs, googleSlides, googleSheets, figma, wordOnline];

/** The rule for this page, if it needs one. */
export function siteRule(href: string = location.href): SiteRule | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  return RULES.find((rule) => rule.matches(url)) ?? null;
}
