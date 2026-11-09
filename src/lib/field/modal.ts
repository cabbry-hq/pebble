/**
 * Dialogs that keep focus inside themselves: a modal <dialog> makes the rest
 * of the page inert, and an aria-modal dialog (X's post composer, most React
 * dialog libraries) sends focus that leaves it straight back. Plain
 * role="dialog" boxes often trap focus too without saying so.
 */
const MODAL = 'dialog:modal, [aria-modal="true"], [role="dialog"], [role="alertdialog"]';

/** The innermost modal holding `el`, looking out through shadow roots; null when it's in the page itself. */
export function modalAround(el: Element): Element | null {
  for (let n: Element | null = el; n;) {
    const modal = n.closest(MODAL);
    if (modal) return modal;
    const root = n.getRootNode();
    n = root instanceof ShadowRoot ? root.host : null;
  }
  return null;
}
