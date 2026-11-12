import type { IslandState } from "@/components/island/state";
import type { CaretRect } from "@/lib/field/caret";

/** What the desktop Island shows, and where. */
export interface DesktopIslandState {
  state: IslandState;
  anchor: CaretRect | null;
  /** Bumped whenever the Island points somewhere new. */
  anchorTick: number;
}

type Listener = () => void;

/** A tiny external store: the native events write it, React reads it with useSyncExternalStore. */
export function createStore(initial: DesktopIslandState) {
  let current = initial;
  const listeners = new Set<Listener>();
  return {
    get: () => current,
    set(next: Partial<DesktopIslandState>) {
      current = { ...current, ...next };
      for (const listener of listeners) listener();
    },
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}

export type IslandStore = ReturnType<typeof createStore>;
