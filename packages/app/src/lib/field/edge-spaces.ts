// CKEditor 5 (Teams, Zendesk, many CMSs) trims the spaces at both ends of
// pasted text, and Pebble writes there by paste. A write that starts or ends
// with a space takes in the text beside it up to the first non-space
// character, so the paste no longer starts or ends with one.

/** A CKEditor 5 editing root holds `el`. */
export const isCkEditor5 = (el: HTMLElement) => !!el.closest(".ck-editor__editable");

const SPACE = /\s/;

/** The text node before (-1) or after (1) `node` inside `host`, or null. */
function textBeside(host: Node, node: Node, dir: -1 | 1): Text | null {
  const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
  walker.currentNode = node;
  return (dir < 0 ? walker.previousNode() : walker.nextNode()) as Text | null;
}

/**
 * Move one end of `range` (-1 its start, 1 its end) past the spaces beside it
 * to the first other character in `host`, and return the text it took in, in
 * page order. Leaves the range alone and returns "" when that end isn't in a
 * text node or there's nothing but spaces up to the edge of `host`.
 */
function takeIn(host: Node, range: Range, dir: -1 | 1): string {
  let node = dir < 0 ? range.startContainer : range.endContainer;
  let at = dir < 0 ? range.startOffset : range.endOffset;
  if (!(node instanceof Text)) return "";
  let taken = "";
  for (;;) {
    const data = (node as Text).data;
    if (dir < 0 ? at > 0 : at < data.length) {
      const ch = dir < 0 ? data[--at] : data[at++];
      taken = dir < 0 ? ch + taken : taken + ch;
      if (!SPACE.test(ch)) break;
      continue;
    }
    const next = textBeside(host, node, dir);
    if (!next) return "";
    node = next;
    at = dir < 0 ? next.data.length : 0;
  }
  if (dir < 0) range.setStart(node, at);
  else range.setEnd(node, at);
  return taken;
}

/**
 * `text` to paste over `range` so neither end is a space: `range` widened
 * past the spaces at that end, and the text it took in added to `text`.
 */
export function guardEdgeSpaces(host: Node, range: Range, text: string): string {
  let out = text;
  if (SPACE.test(out[0] ?? "")) out = takeIn(host, range, -1) + out;
  if (SPACE.test(out[out.length - 1] ?? "")) out += takeIn(host, range, 1);
  return out;
}
