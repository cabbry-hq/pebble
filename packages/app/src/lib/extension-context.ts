import { host } from "@/lib/host";

/**
 * After the extension reloads or updates, the old content script keeps running
 * in open tabs, but every extension API call throws "Extension context
 * invalidated". These helpers let page-side code notice and stand down quietly.
 * On desktop the context never goes away.
 */
export function contextAlive(): boolean {
  return host().alive();
}

/** Runs a platform call (often a cleanup) that may throw once the context is gone. */
export function quietly(fn: () => void) {
  try {
    fn();
  } catch {
    // The extension went away under us; nothing left to clean up.
  }
}
