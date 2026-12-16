import type { StyleChoice } from "@/components/island/session/store";
import type { IslandState } from "@/components/island/state";
import type { CaretRect } from "@/lib/field/caret";
import type { ChargeKey, MarkStyle, Snippet, WritingMode } from "@/lib/storage";
import type { NativeRect } from "~/native";

/** The settings the desktop Island acts on (see `prefs.ts`). */
export interface DesktopPrefs {
  /** Pebble's switch in the tray is on (it may still be paused). */
  on: boolean;
  /** Paused from the tray until then (epoch ms), or 0. */
  pausedUntil: number;
  /** Pro, which the tray's last item names. */
  paid: boolean;
  chargeKey: ChargeKey;
  chargeMs: number;
  /** Candidates and Rewrites as Settings has them, both off while Pebble is off or paused. */
  candidates: boolean;
  rewrites: boolean;
  /** Marks in the box, off while Pebble is off or paused too, and how they're drawn. */
  marks: boolean;
  markStyle: MarkStyle;
  highlightChanges: boolean;
  writingMode: WritingMode;
  /** "Select the first suggestion": Candidates show with the first selected, for Enter to take. */
  autoSelect: boolean;
  /** How long typing pauses before Candidates first show for a word (`suggestDelayMs`). */
  suggestDelay: number;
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
  /** What's in front of the box the Marks are in (other windows, the page's own cards). */
  covers: NativeRect[];
  /** Something covers the Island's place under the word: it opens above the line. */
  preferAbove: boolean;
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
  on: true,
  pausedUntil: 0,
  paid: false,
  chargeKey: "Alt",
  chargeMs: 1000,
  candidates: true,
  rewrites: true,
  marks: true,
  markStyle: "line",
  highlightChanges: true,
  writingMode: "replace",
  autoSelect: false,
  suggestDelay: 280,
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
