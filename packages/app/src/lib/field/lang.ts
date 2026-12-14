/**
 * The language a Field says it's in: the nearest `lang` attribute, looking
 * out through any shadow roots it sits in (a Field inside a web component
 * takes its page's language, which `closest()` alone never reaches).
 */
export function langOf(el: Element): string | undefined {
  for (let at: Element | null = el; at;) {
    const found = at.closest("[lang]");
    if (found) return found.getAttribute("lang") ?? undefined;
    // A shadow root's host is outside it; a document has none.
    at = (at.getRootNode() as Node & { host?: Element }).host ?? null;
  }
  return undefined;
}
