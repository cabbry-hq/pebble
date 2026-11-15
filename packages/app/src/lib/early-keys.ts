/**
 * Key presses heard before the page hears them. A page's own listeners run in
 * the order they were added, so a listener the Island adds once it mounts
 * comes after every one the page added at load: Outlook's ribbon, for one,
 * opens its key tips on a lone Alt before Pebble could keep it. A content
 * script that runs before the page's scripts calls `guardKeys()` first thing,
 * and the Island's key handlers then run from that first listener, where
 * `stopImmediatePropagation` keeps a key the Island takes from every listener
 * the page has.
 */

type KeyHandler = (e: KeyboardEvent) => void;
type Pair = { down: KeyHandler; up: KeyHandler };

const guarded = new WeakMap<Window, Set<Pair>>();

/** Listen for keys in `win` before anything else there does. Call it before the page's scripts run. */
export function guardKeys(win: Window = window): void {
  if (guarded.has(win)) return;
  const pairs = new Set<Pair>();
  guarded.set(win, pairs);
  // Copied first: a handler may stop listening while it runs.
  win.addEventListener("keydown", (e) => [...pairs].forEach((p) => p.down(e)), true);
  win.addEventListener("keyup", (e) => [...pairs].forEach((p) => p.up(e)), true);
}

/**
 * Hear `win`'s keydown and keyup in the capture phase: from the guard when it
 * listens there, so the handlers run ahead of the page's own listeners, or
 * from listeners added now (a frame the guard isn't in, the desktop app).
 * Returns a stop.
 */
export function listenKeys(win: Window, down: KeyHandler, up: KeyHandler): () => void {
  const pairs = guarded.get(win);
  if (pairs) {
    const pair = { down, up };
    pairs.add(pair);
    return () => pairs.delete(pair);
  }
  win.addEventListener("keydown", down, true);
  win.addEventListener("keyup", up, true);
  return () => {
    win.removeEventListener("keydown", down, true);
    win.removeEventListener("keyup", up, true);
  };
}
