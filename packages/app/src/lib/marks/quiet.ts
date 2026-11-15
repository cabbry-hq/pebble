/**
 * Chrome's own red squiggles would double Pebble's Marks: off in a Field
 * while Pebble is Marking it (a language it covers), back as the page had it after.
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
  }

  /** Give the Field its own setting back. */
  restore() {
    const el = this.el;
    if (!el) return;
    if (this.before === null) el.removeAttribute("spellcheck");
    else el.setAttribute("spellcheck", this.before);
    this.el = null;
  }
}
