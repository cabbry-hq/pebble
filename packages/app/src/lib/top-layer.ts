/**
 * Everything Pebble draws over a page is a manual popover in the top layer:
 * above every z-index and the page's own dialogs, and placed against the
 * viewport whatever the shadow host sits in (a transformed or clipping
 * ancestor can't move or cut it). That lets the host live inside a page's
 * dialog or focus trap (see placeHost).
 */

/** Show `el` in the top layer if it isn't there yet. Not in the page, or no Popover API: left as is. */
export function raise(el: HTMLElement | null | undefined): void {
  if (!el?.isConnected) return;
  try {
    if (!el.matches(":popover-open")) el.showPopover();
  } catch {
    // No Popover API: fixed position and z-index still apply.
  }
}

/**
 * Put an open `el` back on top of the top layer: an element that goes full screen
 * after it was shown paints above it. Focus inside (a Composer being typed in) stays.
 */
export function reraise(el: HTMLElement): void {
  if (!el.matches(":popover-open")) return;
  const root = el.getRootNode() as Document | ShadowRoot;
  const focused =
    root.activeElement instanceof HTMLElement && el.contains(root.activeElement) ? root.activeElement : null;
  try {
    el.hidePopover();
    el.showPopover();
  } catch {
    return;
  }
  focused?.focus({ preventScroll: true });
}
