// Parts of a rich-text Field that aren't the writer's prose: code, hidden
// nodes, and what a site rule names (a mail's quoted thread and signature).
// Marks read each as one object character, so nothing in it is checked, and a
// Rewrite of the whole Field stops before such a part at its end.

const ALWAYS = 'pre, code, [aria-hidden="true"], [hidden]';

/** A site rule's own selector for parts to skip (see src/lib/sites). */
let siteSkip: string | null = null;
export function setSiteSkip(selector: string | undefined) {
  siteSkip = selector ?? null;
}

/** Whether `el` is a part of the Field that isn't the writer's prose. */
export function skipped(el: Element): boolean {
  if (el.matches(ALWAYS) || (siteSkip && el.matches(siteSkip))) return true;
  const style = getComputedStyle(el);
  return style.display === "none" || style.visibility === "hidden";
}

/** A node with nothing to read: blank text, a line break, an empty line. */
function blank(n: Node): boolean {
  if (n.nodeType === Node.TEXT_NODE) return !(n as Text).data.trim();
  if (n.nodeType !== Node.ELEMENT_NODE) return true;
  const el = n as Element;
  return el.tagName === "BR" || (!el.textContent?.trim() && !el.querySelector("img, video, iframe"));
}

/**
 * Where the skipped parts at the end of the Field begin (a reply's quote and
 * signature, with nothing of the writer's after them), or null when the Field
 * doesn't end in one. The blank lines before them go with them, so a Rewrite
 * keeps the gap above the signature. Looks inside the last part that holds
 * writing, since a mail's signature often sits in the same block as the reply.
 */
export function trailingSkip(parent: Node): Node | null {
  let start: Node | null = null;
  for (let n = parent.lastChild; n; n = n.previousSibling) {
    if (n.nodeType === Node.ELEMENT_NODE && skipped(n as Element)) {
      start = n;
      continue;
    }
    if (blank(n)) {
      if (start) start = n;
      continue;
    }
    return trailingSkip(n) ?? start;
  }
  return start;
}
