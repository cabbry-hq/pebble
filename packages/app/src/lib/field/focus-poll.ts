import { focusedEditable } from "./field";

/** How often to look for a Field that has focus with no focus event having said so. */
const POLL_MS = 1000;

/**
 * Some pages focus a box before Pebble listens (or make the focused element
 * editable afterwards), and no `focusin` ever says so. While the tab is
 * visible and `held()` is false, this looks once a second and hands what has
 * focus to `found`. Returns a stop.
 */
export function pollFocus(held: () => boolean, found: (el: HTMLElement) => void): () => void {
  const timer = window.setInterval(() => {
    if (document.visibilityState !== "visible" || held()) return;
    const el = focusedEditable();
    if (el) found(el);
  }, POLL_MS);
  return () => window.clearInterval(timer);
}
