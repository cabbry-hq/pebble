/**
 * Other checkers' underlines would double Pebble's Marks. While Pebble is
 * Marking a Field (in a language it covers): Chrome's red squiggles are off in
 * it, and a site's own checker is hidden by the site rule's `quiet` stylesheet
 * (Gmail's, Outlook's). Both come back as the page had them after. Nothing in
 * the site's settings changes.
 */
export class Spellcheck {
  private el: HTMLElement | null = null;
  private before: string | null = null;

  /** Marking `el` (or not, in a language Pebble doesn't cover). */
  set(el: HTMLElement, marking: boolean) {
    if (!marking) return this.restore();
    if (this.el === el) return;
    this.restore();
    this.el = el;
    this.before = el.getAttribute("spellcheck");
    el.setAttribute("spellcheck", "false");
    siteSheet.add(el.ownerDocument);
  }

  /** Give the Field its own setting back. */
  restore() {
    const el = this.el;
    if (!el) return;
    if (this.before === null) el.removeAttribute("spellcheck");
    else el.setAttribute("spellcheck", this.before);
    siteSheet.remove(el.ownerDocument);
    this.el = null;
  }
}

/** The site rule's stylesheet that hides its own checker's underlines (see sites/types.ts). */
class SiteSheet {
  private css: string | null = null;
  private sheet: CSSStyleSheet | null = null;
  private style: HTMLStyleElement | null = null;

  setCss(css: string | undefined) {
    this.css = css ?? null;
    this.sheet = null;
  }

  add(doc: Document) {
    if (!this.css) return;
    // An adopted sheet isn't an inline style, so the page's CSP has no say in it.
    try {
      this.sheet ??= new CSSStyleSheet();
      this.sheet.replaceSync(this.css);
      if (!doc.adoptedStyleSheets.includes(this.sheet))
        doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, this.sheet];
      return;
    } catch {
      // Another document's sheet, or a browser that won't adopt one from here: a <style> then.
    }
    if (this.style?.isConnected) return;
    this.style = doc.createElement("style");
    this.style.textContent = this.css;
    (doc.head ?? doc.documentElement).append(this.style);
  }

  remove(doc: Document) {
    const sheet = this.sheet;
    if (sheet && doc.adoptedStyleSheets.includes(sheet))
      doc.adoptedStyleSheets = doc.adoptedStyleSheets.filter((s) => s !== sheet);
    this.style?.remove();
    this.style = null;
  }
}

const siteSheet = new SiteSheet();

export function setSiteQuiet(css: string | undefined) {
  siteSheet.setCss(css);
}
