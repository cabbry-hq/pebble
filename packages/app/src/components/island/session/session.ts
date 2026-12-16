import type { CaretRect } from "@/lib/field/caret";
import type { Field, TargetText } from "@/lib/field/field";
import type { MarksController } from "@/lib/marks/controller";
import type { RewriteRequest } from "@/lib/messages";
import type { Snippet } from "@/lib/storage";
import type { IslandState } from "../state";
import { createIslandStore, type IslandStore } from "./store";
import { hasOwnSuggestions } from "./text";

const MESSAGE_MS = 3500;

/**
 * A Charge in progress. For its first ALT_SETTLE_MS it is only pending (no
 * pill yet), so a combination like Alt+Tab or Alt+D can cancel it unseen.
 */
export interface Charge {
  timer: number;
  show: number | undefined;
  started: number;
  before: IslandState;
  fired: boolean;
}

/**
 * One Island on one page: its store, and the working parts no view renders
 * (the Field, the text a Rewrite replaces, the stream, timers). Plain fields,
 * read and written by the modules beside this one.
 */
export interface IslandSession {
  readonly store: IslandStore;
  readonly shadowHost: HTMLElement;
  /** The site keeps Tab and Esc for its fields (site rule): pick by clicking. */
  readonly noKeys: boolean;
  field: Field | null;
  /** Where the Island points; recomputed on scroll and resize. */
  anchor: () => CaretRect | null;
  target: TargetText | null;
  /** Where the Rewrite applied with the list left open now sits, to swap the next one in. */
  applied: TargetText | null;
  lastRequest: RewriteRequest | null;
  restoreSelection: (() => void) | null;
  /** Stops the Rewrites streaming in, if any. */
  stopRewrites: (() => void) | null;
  /** Bumped per lookup, so only the newest answer shows. */
  analyzeSeq: number;
  dismissed: { word: string; start: number; at: number } | null;
  charge: Charge | null;
  messageTimer: number | undefined;
  learnTimer: number | undefined;
  /** The Rewrites a Composer was opened over, so it can go back to them. */
  refineFrom: Extract<IslandState, { kind: "rewrites" }> | null;
  /** Alt over Rewrites waits briefly, so Alt+Tab and friends don't open the Composer. */
  altOverRewrites: number | undefined;
  /** The last input in the Field: typed by the writer (trusted), and what it added. */
  lastInput: { trusted: boolean; data: string | null };
  /** The Style a Composer starts on here: this site's, else the default. */
  homeStyle: string | undefined;
  snippets: Snippet[];
  /** How long typing pauses before Candidates first show (`suggestDelayMs`). */
  suggestDelay: number;
  /** While the Style menu is open, how to close it: Esc closes the menu first. */
  styleMenuClose: (() => void) | null;
  /** Called once per frame while the page scrolls or resizes. */
  readonly viewportListeners: Set<(resized: boolean) => void>;
  /** The underlines in the focused Field (none where the shadow root is closed). */
  marks: MarksController | null;
  /** The Field where the page wouldn't show the Island: its keys stay the page's (see seen.ts). */
  unseenIn: HTMLElement | null;
}

export function createSession(shadowHost: HTMLElement, noKeys: boolean): IslandSession {
  return {
    store: createIslandStore(),
    shadowHost,
    noKeys,
    field: null,
    anchor: () => null,
    target: null,
    applied: null,
    lastRequest: null,
    restoreSelection: null,
    stopRewrites: null,
    analyzeSeq: 0,
    dismissed: null,
    charge: null,
    messageTimer: undefined,
    learnTimer: undefined,
    refineFrom: null,
    altOverRewrites: undefined,
    lastInput: { trusted: false, data: null },
    homeStyle: undefined,
    snippets: [],
    suggestDelay: 280,
    styleMenuClose: null,
    viewportListeners: new Set(),
    marks: null,
    unseenIn: null,
  };
}

/** What the Island shows right now. */
export const islandState = (s: IslandSession): IslandState => s.store.getState().state;

export function setState(s: IslandSession, next: IslandState): void {
  s.store.setState({ state: next });
}

/** Where the highlight rests outside Pick Mode. */
export const restingHighlight = (s: IslandSession): number => (s.store.getState().prefs.autoSelect ? 0 : -1);

export function chooseStyle(s: IslandSession, id: string | undefined): void {
  s.store.setState({ styleId: id });
}

export function stopStream(s: IslandSession): void {
  const stop = s.stopRewrites;
  s.stopRewrites = null;
  stop?.();
}

export function hide(s: IslandSession): void {
  stopStream(s);
  s.styleMenuClose = null;
  window.clearTimeout(s.messageTimer);
  if (s.charge) {
    window.clearTimeout(s.charge.timer);
    window.clearTimeout(s.charge.show);
  }
  s.charge = null;
  s.applied = null;
  setState(s, { kind: "hidden" });
}

/** The second Esc's offer to learn the word just dismissed ends: the writer typed on or left the Field. */
export function forgetLearnable(s: IslandSession): void {
  window.clearTimeout(s.learnTimer);
  if (s.store.getState().learnable) s.store.setState({ learnable: false });
}

export function showMessage(s: IslandSession, text: string, tone: "error" | "info"): void {
  window.clearTimeout(s.messageTimer);
  setState(s, { kind: "message", text, tone });
  s.messageTimer = window.setTimeout(() => {
    if (islandState(s).kind === "message") setState(s, { kind: "hidden" });
  }, MESSAGE_MS);
}

/** The Island points somewhere new: place it again, above a box that suggests on its own. */
export function reanchor(s: IslandSession, f: Field | null): void {
  s.store.setState((st) => ({ anchorTick: st.anchorTick + 1, preferAbove: hasOwnSuggestions(f?.el ?? null) }));
}

/**
 * Keep the Island where it is now, relative to the Field rather than the
 * caret, so it scrolls with the page but ignores the caret moving under it.
 */
export function pinAnchorToField(s: IslandSession, f: Field): void {
  const r = s.anchor();
  if (!r) return;
  const box = f.el.getBoundingClientRect();
  const dx = r.left - box.left;
  const dy = r.top - box.top;
  s.anchor = () => {
    const now = f.el.getBoundingClientRect();
    return { left: now.left + dx, top: now.top + dy, height: r.height };
  };
}

/**
 * Point the Island at the caret, but only when it is opening. Within one
 * visible session the anchor stays put (a Charge, then Rewrites, the Composer,
 * Rewrites again), so the shape changes in place instead of jumping. The caret
 * is read once and pinned to the Field: read live, it would follow focus into
 * the Composer, where the Field has no caret and the Island fell back to the
 * box's corner.
 */
export function anchorAtCaret(s: IslandSession): void {
  if (islandState(s).kind !== "hidden") return;
  const f = s.field;
  s.anchor = () => f?.caretRect() ?? null;
  if (f) pinAnchorToField(s, f);
  reanchor(s, f);
}

export function restoreFocus(s: IslandSession): void {
  const restore = s.restoreSelection;
  s.restoreSelection = null;
  restore?.();
}
