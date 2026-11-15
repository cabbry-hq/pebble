import { drawnField } from "@/lib/field/drawn";

/** A dialog or modal the Field sits in, which a page fades out before removing it. */
const DIALOG = 'dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]';

/**
 * Whether the Field Marks hold is gone for the writer, though still in the
 * page: removed, locked (a chat box disabled while a message sends), hidden
 * (a frame hidden instead of removed), or in a dialog fading out.
 */
export function fieldGone(el: HTMLElement): boolean {
  if (!el.isConnected) return true;
  if (drawnField(el)) return false; // It says itself when the writer leaves it.
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    if (el.readOnly || el.disabled) return true;
  } else if (!el.isContentEditable) return true;
  if (el.closest("[hidden], [inert]")) return true;
  if (getComputedStyle(el).visibility === "hidden" || !el.getClientRects().length) return true;
  const dialog = el.closest(DIALOG);
  return !!dialog && Number(getComputedStyle(dialog).opacity) < 0.2;
}
