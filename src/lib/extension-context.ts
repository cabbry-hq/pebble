import { browser } from "#imports";

/**
 * After the extension reloads or updates, the old content script keeps running
 * in open tabs, but every extension API call throws "Extension context
 * invalidated". These helpers let page-side code notice and stand down quietly.
 */
export function contextAlive(): boolean {
  try {
    return !!browser.runtime?.id;
  } catch {
    return false;
  }
}

/** Runs an extension API call (often a cleanup) that may throw once the context is gone. */
export function quietly(fn: () => void) {
  try {
    fn();
  } catch {
    // The extension went away under us; nothing left to clean up.
  }
}
