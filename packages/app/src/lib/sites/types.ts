/**
 * What a site needs that the general behaviour gets wrong. One file per site
 * (or per family of sites), registered in ./index.ts. Keep rules to facts
 * about the site, found by testing it, with the reason written down.
 */
export interface SiteRule {
  /** Short name for logs and tests. */
  id: string;
  /** Whether this rule applies to the page. */
  matches(url: URL): boolean;
  /** Stay completely off: no Island, no keys, nothing mounted. */
  off?: boolean;
  /**
   * The site's fields need Tab and Esc themselves (spreadsheet cells: next
   * cell, cancel edit). The Island still shows Candidates, picked by clicking,
   * but never takes those keys.
   */
  noKeys?: boolean;
  /** Fields on this site that must be left alone (e.g. a canvas app's hidden typing box). */
  ignore?: (field: HTMLElement) => boolean;
}
