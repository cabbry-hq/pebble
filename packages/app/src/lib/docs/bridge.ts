import { DOCS_CALL, DOCS_REPLY, type DocsCall, type DocsReply, type DocsSpan } from "./wire";

/** The document as it is now. */
export interface DocsReading {
  /** Counts up each time the text changes. */
  v: number;
  /**
   * The whole document as Docs keeps it: the body first, then its other
   * sections (headers, footers, footnotes), each starting with U+0003;
   * paragraphs end in "\n", and a wrapped line isn't broken.
   */
  raw: string;
  /** `raw` with Docs' own marks (sections, table cells, page breaks) read as line ends: the same offsets. */
  text: string;
  /** What is selected (a caret is an empty span). Null when Docs has none, or several. */
  selection: DocsSpan | null;
}

// Tab and "\n" are text; the rest are Docs' marks.
// oxlint-disable-next-line no-control-regex -- Docs marks its sections and table cells with control characters.
const MARKS = /[\u0000-\u0008\u000b-\u001f]/g;

let held: { v: number; raw: string; text: string } = { v: -1, raw: "", text: "" };

/**
 * Read the document from Pebble's script in the page's own world, selecting
 * `select` first when given. Null when that script isn't there (a tab opened
 * before Pebble was installed) or Docs hasn't the document ready.
 */
export function askDocs(select?: DocsSpan): DocsReading | null {
  let detail: unknown;
  const hear = (e: Event) => {
    detail = (e as CustomEvent<unknown>).detail;
  };
  const call: DocsCall = { have: held.v, ...(select && { select }) };
  document.addEventListener(DOCS_REPLY, hear);
  document.dispatchEvent(new CustomEvent(DOCS_CALL, { detail: JSON.stringify(call) }));
  document.removeEventListener(DOCS_REPLY, hear);
  if (typeof detail !== "string") return null;
  let reply: DocsReply;
  try {
    reply = JSON.parse(detail) as DocsReply;
  } catch {
    return null;
  }
  if (!reply) return null;
  if (typeof reply.text === "string") held = { v: reply.v, raw: reply.text, text: reply.text.replace(MARKS, "\n") };
  else if (reply.v !== held.v) return null;
  return { ...held, selection: reply.selection };
}
