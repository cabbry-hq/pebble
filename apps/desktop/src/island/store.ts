import type { StyleChoice } from "@/components/island/session/store";
import type { IslandState } from "@/components/island/state";
import type { CaretRect } from "@/lib/field/caret";
import type { ChargeKey, Snippet, WritingMode } from "@/lib/storage";

/** The settings the desktop Island acts on (see `prefs.ts`). */
export interface DesktopPrefs {
  chargeKey: ChargeKey;
  chargeMs: number;
  candidates: boolean;
  rewrites: boolean;
  highlightChanges: boolean;
  writingMode: WritingMode;
  /** Apps Pebble is off in, by executable ("notepad.exe"): the extension's site list, shared. */
  offIn: string[];
  /** Each app's Style, by executable (Pro). */
  appStyles: Record<string, string>;
  defaultStyleId: string | undefined;
  /** The Snippets in use (free: the first few). */
  snippets: Snippet[];
}

/** What the desktop Island shows, and where. */
export interface DesktopIslandState {
  state: IslandState;
  anchor: CaretRect | null;
  /** Bumped whenever the Island points somewhere new. */
  anchorTick: number;
  prefs: DesktopPrefs;
  /** The Styles the Composer switches between (free: the first two). */
  styles: StyleChoice[];
  /** The Style the Composer's request will use. */
  styleId: string | undefined;
  /** Composer history, newest first. */
  history: string[];
}

type Listener = () => void;

export const DEFAULT_PREFS: DesktopPrefs = {
  chargeKey: "Alt",
  chargeMs: 1000,
  candidates: true,
  rewrites: true,
  highlightChanges: true,
  writingMode: "replace",
  offIn: [],
  appStyles: {},
  defaultStyleId: undefined,
  snippets: [],
};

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
