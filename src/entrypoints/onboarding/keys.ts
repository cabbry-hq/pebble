/** The key went to something that types or picks on its own: a field, a menu, or the Island. */
export function typing(e: KeyboardEvent): boolean {
  const target = e.composedPath()[0];
  if (!(target instanceof HTMLElement)) return false;
  // Inside a shadow root (the Island's Composer), closest() can't see the host.
  if (target.getRootNode() instanceof ShadowRoot) return true;
  if (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
    return true;
  return target.closest("[role=listbox],[role=menu],[role=combobox]") !== null;
}

/** Buttons and links answer Enter themselves; so do answers (Choices). */
export function answersEnter(e: KeyboardEvent): boolean {
  const target = e.composedPath()[0];
  return target instanceof HTMLElement && target.closest("button,a") !== null;
}
