/**
 * How Pebble's content script talks to its script in the Docs page's own
 * world (page-world.ts): one event asks, one answers, the answer sent while
 * the question is still being dispatched, so asking is a plain function call.
 * Both carry JSON in the event's `detail`: a string crosses between a page
 * and a content script in every browser.
 */
export const DOCS_CALL = "pebble-docs-call";
export const DOCS_REPLY = "pebble-docs-reply";

/** Offsets in the document's text, as Docs counts them. */
export interface DocsSpan {
  start: number;
  end: number;
}

export interface DocsCall {
  /** The version of the text the asker holds: the answer leaves the text out when it's still that one. */
  have: number;
  /** Select this before answering. */
  select?: DocsSpan;
}

/** Null until Docs has the document ready. */
export type DocsReply = {
  /** Counts up each time the text changes. */
  v: number;
  text?: string;
  /** What is selected (a caret is an empty span). Null when Docs has none, or several. */
  selection: DocsSpan | null;
} | null;
