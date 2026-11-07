import { createStore, type StoreApi } from "zustand/vanilla";
import type { ChargeKey, MarkStyle, WritingMode } from "@/lib/storage";
import type { IslandState } from "../state";

/** The settings the Island acts on, as last read from storage. */
export interface IslandPrefs {
  /** The key that Charges (shown in hints). */
  chargeKey: ChargeKey;
  chargeMs: number;
  candidates: boolean;
  /** Underline misspellings and grammar slips in the Field. */
  marks: boolean;
  markStyle: MarkStyle;
  rewrites: boolean;
  writingMode: WritingMode;
  autoSelect: boolean;
  closeAfter: WritingMode[];
  /** Mark what each Rewrite changed. */
  highlightChanges: boolean;
}

/** A Style as the Composer lists it. */
export interface StyleChoice {
  id: string;
  name: string;
}

/**
 * What the Island shows. The views render from it; page listeners and actions
 * read it with `getState()`, so nothing keeps a ref in step with it.
 */
export interface IslandStoreState {
  state: IslandState;
  /** Changes whenever the Island is pointed at a new anchor. */
  anchorTick: number;
  /** The Field has its own suggestions under it (a search box): open above. */
  preferAbove: boolean;
  /** Off on this site. */
  enabled: boolean;
  /** Composer history, newest first. */
  history: string[];
  /** A word was just dismissed: a second Esc offers to learn it. */
  learnable: boolean;
  prefs: IslandPrefs;
  /** The Styles the Composer switches between (free: the first two). */
  styles: StyleChoice[];
  /** The Style the Composer's request will use. */
  styleId: string | undefined;
}

export type IslandStore = StoreApi<IslandStoreState>;

const DEFAULT_PREFS: IslandPrefs = {
  chargeKey: "Alt",
  chargeMs: 1000,
  candidates: true,
  marks: true,
  markStyle: "line",
  rewrites: true,
  writingMode: "replace",
  autoSelect: false,
  closeAfter: [],
  highlightChanges: true,
};

export function createIslandStore(): IslandStore {
  return createStore<IslandStoreState>()(() => ({
    state: { kind: "hidden" },
    anchorTick: 0,
    preferAbove: false,
    enabled: true,
    history: [],
    learnable: false,
    prefs: DEFAULT_PREFS,
    styles: [],
    styleId: undefined,
  }));
}

/** Sets `next` only if some of it changed, so reading a setting again doesn't re-render the Island. */
export function patch(store: IslandStore, next: Partial<IslandStoreState>): void {
  const now = store.getState();
  const keys = Object.keys(next) as (keyof IslandStoreState)[];
  if (keys.some((key) => !Object.is(now[key], next[key]))) store.setState(next);
}
