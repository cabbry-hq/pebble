import { isKde, isLinux, isMac } from "@/lib/keys";
import { composeCancel, composerReady, focusIsland } from "~/native";

/** How long the Composer's box may take to have focus once the window has the keyboard. */
const FOCUS_WAIT_MS = 500;
const FOCUS_POLL_MS = 16;

/** The element with focus, inside shadow roots too (the Island is a web component). */
function deepActive(): Element | null {
  let el = document.activeElement;
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
  return el;
}

/** How often the window asks for the keyboard again while it hasn't got it. */
const FOCUS_AGAIN_MS = 96;

/**
 * Until the Composer's box has the keys this window gets, or a short while
 * has passed. On a Mac, Pebble becoming the active app can hand the
 * keyboard to another of its windows (Settings, left open), so the Island asks
 * again while it doesn't have it.
 */
async function boxFocused(live: () => boolean) {
  for (let waited = 0; waited < FOCUS_WAIT_MS && live(); waited += FOCUS_POLL_MS) {
    if (document.hasFocus() && deepActive()?.tagName === "TEXTAREA") return;
    if (waited > 0 && waited % FOCUS_AGAIN_MS === 0 && !document.hasFocus()) await focusIsland().catch(() => {});
    await new Promise((r) => setTimeout(r, FOCUS_POLL_MS));
  }
}

/**
 * Give the Composer the keyboard. Rust keeps every key from the moment the
 * Composer starts opening (`composeStart`, or the first letter typed over
 * Rewrites); once its box has focus, what they typed comes to `typed`, and
 * keys reach the box from then on. False when the keyboard couldn't be
 * taken: what was typed goes to the app instead. It stops once `live` says
 * the Composer closed (or a newer one opened), and leaves what Rust keeps
 * alone from then on: that is the newer Composer's, or was let go already.
 */
export async function takeKeyboard(typed: (text: string) => void, live: () => boolean): Promise<boolean> {
  try {
    await focusIsland();
  } catch {
    if (live()) void composeCancel().catch(() => {});
    return false;
  }
  await boxFocused(live);
  if (!live()) return false;
  const text = await composerReady().catch(() => "");
  if (text) typed(text);
  return true;
}

export const NO_KEYBOARD = `${isMac ? "macOS" : isKde ? "KDE Plasma" : isLinux ? "GNOME" : "Windows"} didn't let Pebble take the keyboard. Try again.`;
