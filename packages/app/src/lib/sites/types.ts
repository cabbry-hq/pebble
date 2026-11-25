import type { DrawnField } from "@/lib/field/drawn";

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
  /**
   * Parts of a Field that aren't the writer's prose (a mail's quoted thread,
   * its signature), as a selector. Marks skip them, and a Rewrite of the
   * whole Field stops before them when they end it (see field/skip.ts).
   */
  skip?: string;
  /**
   * CSS that hides the site's own spelling and grammar underlines, so they
   * don't double Pebble's Marks. Added only while Pebble Marks a Field on the
   * site, and taken away after (see marks/quiet.ts).
   */
  quiet?: string;
  /** Fields on this site that must be left alone (e.g. a canvas app's hidden typing box). */
  ignore?: (field: HTMLElement) => boolean;
  /**
   * The site draws its text itself (a canvas), so no element is the Field:
   * this returns the Field while the writer is in it.
   */
  field?: () => DrawnField | null;
}
