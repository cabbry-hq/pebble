import { blank } from "@/lib/field/edit";
import { request } from "@/lib/messages";
import { pageHost } from "@/lib/sites";
import * as settings from "@/lib/storage";
import { tipSignal } from "../tips";
import { applyRewrite } from "./apply-rewrite";
import { openComposer, startRequest } from "./requests";
import {
  chooseStyle,
  forgetLearnable,
  hide,
  islandState,
  reanchor,
  restingHighlight,
  restoreFocus,
  setState,
  type IslandSession,
} from "./session";
import { pageContext } from "./text";

/** How long the second Esc has to offer "Learn this word". */
const LEARN_WINDOW_MS = 2500;

/** What the views can ask of the Island. Made once per session: each reads the store when called. */
export function islandActions(s: IslandSession) {
  /** Apply a Candidate; `suffix` is typed after it (Space-accept adds " "). */
  const pick = (index: number, suffix = "") => {
    const st = islandState(s);
    if (st.kind !== "candidates") return;
    const c = st.candidates[index];
    if (!c || !s.field) return;
    // A Mark mid-text has its space: Space-accept types one only after the word being written.
    s.field.replaceWord(st.word, c.word + (st.mark && !st.space ? "" : suffix));
    hide(s);
  };

  const cancelComposer = () => {
    // Esc comes here (the Island's Esc listener runs first and keeps the key
    // to itself): with the Style menu open, it closes just the menu.
    const closeMenu = s.styleMenuClose;
    if (closeMenu) {
      s.styleMenuClose = null;
      closeMenu();
      return;
    }
    const back = s.refineFrom;
    s.refineFrom = null;
    if (back) {
      // Esc in a Composer opened over Rewrites returns to that list.
      setState(s, back);
      restoreFocus(s);
      return;
    }
    hide(s);
    restoreFocus(s);
  };

  return {
    pick,
    cancelComposer,
    /** From a Composer opened over Rewrites: back to that list. */
    backToRewrites: cancelComposer,
    cycleStyle(delta: number) {
      const { styles, styleId } = s.store.getState();
      if (styles.length < 2) return;
      const at = Math.max(
        0,
        styles.findIndex((st) => st.id === styleId),
      );
      chooseStyle(s, styles[(at + delta + styles.length) % styles.length].id);
    },
    setStyle(id: string) {
      if (s.store.getState().styles.some((st) => st.id === id)) chooseStyle(s, id);
    },
    styleMenu(close: (() => void) | null) {
      s.styleMenuClose = close;
    },
    next() {
      const st = islandState(s);
      if (st.kind !== "candidates") return;
      // With the first already picked, Tab moves on to the second.
      const from = st.picking || st.highlight >= 0 ? st.highlight : -1;
      setState(s, { ...st, picking: true, step: 1, highlight: (from + 1) % st.candidates.length });
    },
    previous() {
      const st = islandState(s);
      if (st.kind !== "candidates") return;
      const n = st.candidates.length;
      const highlight = st.picking || st.highlight > 0 ? (st.highlight - 1 + n) % n : n - 1;
      setState(s, { ...st, picking: true, step: -1, highlight });
    },
    /** Accept the highlighted Candidate. False when none is: the key (Enter, Space) is the page's. */
    acceptHighlighted(suffix?: string): boolean {
      const st = islandState(s);
      if (st.kind !== "candidates" || st.highlight < 0) return false;
      pick(st.highlight, suffix);
      return true;
    },
    leavePickMode() {
      const st = islandState(s);
      if (st.kind === "candidates") setState(s, { ...st, picking: false, highlight: restingHighlight(s) });
    },
    /** Esc: false when there was nothing to do (no second Esc on the word just dismissed). */
    dismiss(): boolean {
      const st = islandState(s);
      const f = s.field;
      if (st.kind === "candidates") {
        if (st.mark) s.marks?.ignore(st.mark);
        s.dismissed = { word: st.word.word, start: st.word.start, at: performance.now() };
        hide(s);
        s.store.setState({ learnable: true });
        window.clearTimeout(s.learnTimer);
        s.learnTimer = window.setTimeout(() => s.store.setState({ learnable: false }), LEARN_WINDOW_MS);
        return true;
      }
      if (st.kind === "hidden") {
        // Second Esc on the same word: offer to learn it.
        forgetLearnable(s);
        const d = s.dismissed;
        const word = f?.wordAtCaret();
        if (d && word && word.start === d.start && word.word === d.word && performance.now() - d.at < LEARN_WINDOW_MS) {
          s.dismissed = { ...d, at: 0 };
          s.anchor = () => f!.wordRect(word);
          reanchor(s, f);
          setState(s, { kind: "learn", word: word.word, learned: false });
          return true;
        }
        return false;
      }
      // Rewrites on their way stay: Esc is kept from the page, and does nothing.
      if (st.kind === "generating") return true;
      if (st.kind === "composer") cancelComposer();
      else hide(s);
      return true;
    },
    learn() {
      const st = islandState(s);
      if (st.kind !== "learn" || st.learned) return;
      void request("words:learn", { word: st.word }).then(() => {
        // The writer may have moved on while it saved: don't bring the Island back.
        const now = islandState(s);
        if (now.kind !== "learn" || now.word !== st.word) return;
        setState(s, { kind: "learn", word: st.word, learned: true });
        // Only this word's prompt, learned: a newer one (another word) stays up.
        window.setTimeout(() => {
          const shown = islandState(s);
          if (shown.kind === "learn" && shown.word === st.word && shown.learned) hide(s);
        }, 900);
      });
    },
    submitInstruction(instruction: string) {
      const st = islandState(s);
      const target = s.target;
      if (st.kind !== "composer" || !target) return;
      const trimmed = instruction.trim();
      // An empty box with no Instruction: nothing to ask for yet.
      if (!trimmed && blank(target.text) && !st.refining) return;
      if (trimmed) {
        const { history } = s.store.getState();
        const next = [trimmed, ...history.filter((h) => h !== trimmed)].slice(0, settings.MAX_INSTRUCTION_HISTORY);
        s.store.setState({ history: next });
        void settings.instructionHistory.setValue(next);
        tipSignal({ kind: "instruction", text: trimmed });
      }
      restoreFocus(s);
      void startRequest(s, {
        targetText: target.text,
        instruction: trimmed || undefined,
        previous: st.refining ?? undefined,
        context: pageContext(),
        styleId: s.store.getState().styleId,
        host: pageHost(),
      });
    },
    /** Over Rewrites: open the Composer to refine them (what the Charge key does there). */
    refine() {
      const st = islandState(s);
      if (st.kind === "rewrites") openComposer(s, st);
    },
    moveRewrite(delta: number) {
      const st = islandState(s);
      if (st.kind !== "rewrites") return;
      const n = st.rewrites.length;
      setState(s, { ...st, highlight: (st.highlight + delta + n) % n });
    },
    applyRewrite: (index: number, mode?: settings.WritingMode, linger?: number) => applyRewrite(s, index, mode, linger),
    openSettings() {
      void request("options:open", null);
      hide(s);
    },
    /** The Style menu's way out: the Styles page, in a new tab, at this site's row. */
    openStyles() {
      const host = pageHost();
      void request("options:open", { path: host ? `/styles?site=${encodeURIComponent(host)}` : "/styles" });
      hide(s);
    },
  };
}

export type IslandActions = ReturnType<typeof islandActions>;
