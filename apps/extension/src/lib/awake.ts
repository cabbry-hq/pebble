import { browser } from "#imports";

/** Under the 30 s of quiet after which a browser puts the background to rest. */
const EVERY_MS = 20_000;

/**
 * Keeps the background running while it waits on something no extension event
 * marks: a person signing in, a model that hasn't answered yet. Browsers rest a
 * background that goes 30 s without an event or an API call (Firefox does it
 * even with a reply still owed), so this makes a call that often until the
 * returned function is called.
 */
export function stayAwake(): () => void {
  const timer = setInterval(() => void browser.runtime.getPlatformInfo(), EVERY_MS);
  return () => clearInterval(timer);
}
