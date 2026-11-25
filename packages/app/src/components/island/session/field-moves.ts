import { watchMoves } from "@/lib/field/moves";
import { islandState, type IslandSession } from "./session";

/**
 * While the Island shows, its Field moving with no scroll (an attachment put
 * above it, a panel opening beside it) places the Island again, as scrolling
 * does: it points at a word in that Field. Returns a stop.
 */
export function followFieldMoves(s: IslandSession): () => void {
  let watched: Element | null = null;
  let stop = () => {};
  let frame = 0;
  const moved = () => {
    frame ||= requestAnimationFrame(() => {
      frame = 0;
      for (const listener of s.viewportListeners) listener(false);
    });
  };
  // Help for a Mark sets the Field before it shows, so the state changing is when to look.
  const sync = () => {
    const el = islandState(s).kind === "hidden" ? null : (s.field?.el ?? null);
    if (el === watched) return;
    stop();
    watched = el;
    stop = el ? watchMoves(el, moved) : () => {};
  };
  const unsubscribe = s.store.subscribe((now, before) => now.state !== before.state && sync());
  sync();
  return () => {
    unsubscribe();
    stop();
    cancelAnimationFrame(frame);
  };
}
