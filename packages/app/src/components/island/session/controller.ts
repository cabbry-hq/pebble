import type { CaretRect } from "@/lib/field/caret";
import { drawnField } from "@/lib/field/drawn";
import type { ChargeKey, WritingMode } from "@/lib/storage";
import type { IslandState } from "../state";
import { islandActions, type IslandActions } from "./actions";
import type { IslandSession } from "./session";
import type { IslandStoreState, StyleChoice } from "./store";

/** What the Island's views read and call. The page builds one from a session; the lab and the demo build their own. */
export interface IslandController {
  state: IslandState;
  /** Where the Island points; recomputed on scroll and resize. */
  anchor: () => CaretRect | null;
  /** Changes whenever the Island is pointed at a new anchor. */
  anchorTick: number;
  /**
   * Calls `listener` once per frame while the page scrolls or resizes
   * (`resized` is true when the viewport changed size). Returns an unsubscribe.
   * Stable across renders: scrolling never re-renders the tree.
   */
  onViewportChange(listener: (resized: boolean) => void): () => void;
  enabled: boolean;
  /** Mark what each Rewrite changed. */
  highlightChanges: boolean;
  /** The key that Charges (shown in hints). */
  chargeKey: ChargeKey;
  /** A word was just dismissed: a second Esc offers to learn it. */
  learnable: boolean;
  /** The site keeps Tab and Esc for its fields (site rule): pick by clicking. */
  noKeys: boolean;
  /**
   * Where the Field's keys are pressed, when that isn't this page: a Field
   * that draws its own text (Google Docs) may type through a frame of its own.
   */
  keys?: Window;
  /**
   * The Field shows its own suggestion list below it (a combobox: search boxes
   * on Google, YouTube, Reddit…), so the Island opens above instead of covering it.
   */
  preferAbove: boolean;
  /** Composer history, newest first. */
  history: string[];
  next(): void;
  previous(): void;
  /** Apply a Candidate; `suffix` is typed after it (Space-accept adds " "). */
  pick(index: number, suffix?: string): void;
  /** Accept the highlighted Candidate. False when none is, so the key is the page's. */
  acceptHighlighted(suffix?: string): boolean | void;
  leavePickMode(): void;
  /** Esc. False when there was nothing to do, so the key is the page's. */
  dismiss(): boolean | void;
  learn(): void;
  submitInstruction(instruction: string): void;
  cancelComposer(): void;
  /** From a Composer opened over Rewrites: back to that list. */
  backToRewrites(): void;
  /** Over Rewrites: open the Composer to refine them (what the Charge key does there). */
  refine(): void;
  moveRewrite(delta: number): void;
  /**
   * Write Rewrite `index` the way `mode` says (default: the Writing setting).
   * The list then closes or stays open, as "Close after" says for that mode;
   * open, the next Rewrite applied is swapped in for this one. With `linger`,
   * a closing Island stays up that long first so a button can show its check.
   * Resolves true once it's done, false if a note replaced the list instead
   * (page blocked copying, text changed).
   */
  applyRewrite(index: number, mode?: WritingMode, linger?: number): Promise<boolean>;
  /** The Styles the Composer switches between (free: the first two). */
  styles: StyleChoice[];
  /** The Style the Composer's request will use. */
  styleId: string | undefined;
  /** Tab / Shift+Tab in the Composer: the next or previous Style. */
  cycleStyle(delta: number): void;
  /** The Composer's Style menu: use this one. */
  setStyle(id: string): void;
  /** The Style menu opened (with the way to close it) or closed (null). While it's open, Esc closes it. */
  styleMenu(close: (() => void) | null): void;
  openSettings(): void;
  /** The Style menu's way out: the Styles page, in a new tab. */
  openStyles(): void;
}

/** The parts of a controller that never change for a session: its actions and its viewport feed. */
export interface ControllerParts extends IslandActions {
  anchor: () => CaretRect | null;
  onViewportChange(listener: (resized: boolean) => void): () => void;
}

export function controllerParts(s: IslandSession): ControllerParts {
  return {
    ...islandActions(s),
    anchor: () => s.anchor(),
    onViewportChange(listener) {
      s.viewportListeners.add(listener);
      return () => void s.viewportListeners.delete(listener);
    },
  };
}

/** The controller for what the store holds now: new values, the same functions. */
export function controllerFor(s: IslandSession, parts: ControllerParts, st: IslandStoreState): IslandController {
  return {
    ...parts,
    state: st.state,
    anchorTick: st.anchorTick,
    enabled: st.enabled,
    highlightChanges: st.prefs.highlightChanges,
    chargeKey: st.prefs.chargeKey,
    learnable: st.learnable,
    noKeys: s.noKeys,
    keys: s.field ? drawnField(s.field.el)?.keys : undefined,
    preferAbove: st.preferAbove,
    history: st.history,
    styles: st.styles,
    styleId: st.styleId,
  };
}
