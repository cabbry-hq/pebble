import type { CaretRect } from "@/lib/field/caret";
import { wordBefore } from "@/lib/field/edit";
import { request } from "@/lib/messages";
import { keyboardRows } from "@/lib/words/layout";
import { passKey, replaceBeforeCaret, setIsland, type FieldEvent, type IslandKey, type KeyLevel } from "~/native";
import { createStore, type IslandStore } from "./store";

/** How long the overlay stays up after the Island hides, for its exit animation. */
const HIDE_AFTER = 400;

const near = (a: CaretRect, b: CaretRect) => Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1;

/**
 * The desktop Island's working state: the native side reports the field after
 * each key, this looks the word up and shows Candidates, and keys the hook
 * kept come back here. Milestone 2 does Candidates only.
 */
export function createDesktopSession() {
  const store: IslandStore = createStore({ state: { kind: "hidden" }, anchor: null, anchorTick: 0 });
  /** The field the Candidates on show came from: Rust keeps keys and writes back only for that one. */
  let shownSeq = 0;
  /** Bumped by each field and each pick, so an older lookup's answer is dropped. */
  let lookup = 0;
  /** A word the writer dismissed with Esc, by where it starts on screen: not offered again until it changes. */
  let dismissed: { at: CaretRect; word: string } | null = null;
  /** What Rust last heard, and whether the overlay is up. */
  let sent = "none false";
  let shown = false;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => store.set({ state: { kind: "hidden" } });

  const tell = (level: KeyLevel, count: number, visible: boolean) =>
    void setIsland({ level, count, seq: shownSeq, visible }).catch(() => {});

  /** Tell Rust which keys to keep and whether the overlay is needed. */
  function sync() {
    const st = store.get().state;
    const level: KeyLevel = st.kind !== "candidates" ? "none" : st.picking ? "picking" : "offering";
    const count = st.kind === "candidates" ? Math.min(st.candidates.length, 9) : 0;
    const visible = st.kind !== "hidden";
    const now = level === "none" ? `none ${visible}` : `${level} ${count} ${shownSeq}`;
    if (now === sent) return;
    sent = now;
    clearTimeout(hideTimer);
    if (visible) {
      shown = true;
      tell(level, count, true);
    } else if (!shown) {
      tell("none", 0, false);
    } else {
      tell("none", 0, true);
      hideTimer = setTimeout(() => {
        shown = false;
        tell("none", 0, false);
      }, HIDE_AFTER);
    }
  }
  store.subscribe(sync);
  // A reloaded webview starts here: whatever an earlier one asked Rust to keep is let go.
  tell("none", 0, false);

  async function onField({ seq, field }: FieldEvent) {
    const mine = ++lookup;
    if (!field?.anchor) return hide();
    const caret = field.before.length;
    const hit = wordBefore(field.before + field.after, caret);
    if (!hit || hit.word.length < 2) {
      dismissed = null;
      return hide();
    }
    // `before` is a window that slides as the text grows, so a word is known by where it starts on screen.
    if (dismissed && !(near(dismissed.at, field.anchor) && hit.word.startsWith(dismissed.word))) dismissed = null;
    if (dismissed) return hide();
    let result;
    try {
      result = await request("words:analyze", { word: hit.word, lang: undefined, layout: await keyboardRows() });
    } catch {
      return;
    }
    if (mine !== lookup) return;
    if (!result.candidates.length) return hide();
    const prev = store.get();
    shownSeq = seq;
    const sameWord = prev.state.kind === "candidates" && prev.anchor !== null && near(prev.anchor, field.anchor);
    store.set({
      state: {
        kind: "candidates",
        word: { word: hit.word, start: hit.start, end: caret },
        candidates: result.candidates,
        highlight: -1,
        picking: false,
      },
      anchor: field.anchor,
      anchorTick: sameWord ? prev.anchorTick : prev.anchorTick + 1,
    });
  }

  /** Write Candidate `index` over the word, then `suffix` (Space types one). */
  function pick(index: number, suffix = "") {
    const st = store.get().state;
    if (st.kind !== "candidates") return;
    const c = st.candidates[index];
    if (!c) return;
    lookup++;
    hide();
    // Code points, as most UI Automation providers count characters; the Rust
    // side checks the selection reads the word, so a miscount fails safely.
    void replaceBeforeCaret(shownSeq, Array.from(st.word.word).length, st.word.word, c.word + suffix).catch(
      (error: unknown) => {
        store.set({
          state: { kind: "message", text: error instanceof Error ? error.message : String(error), tone: "error" },
        });
      },
    );
  }

  function step(delta: 1 | -1) {
    const st = store.get().state;
    if (st.kind !== "candidates") return;
    const n = st.candidates.length;
    const from = st.picking || st.highlight >= 0 ? st.highlight : delta === 1 ? -1 : 0;
    store.set({ state: { ...st, picking: true, step: delta, highlight: (from + delta + n) % n } });
  }

  function leavePick() {
    const st = store.get().state;
    if (st.kind === "candidates") store.set({ state: { ...st, picking: false, highlight: -1 } });
  }

  function dismiss() {
    const { state, anchor } = store.get();
    if (state.kind === "candidates" && anchor) dismissed = { at: anchor, word: state.word.word };
    hide();
  }

  /** Act on a kept key, as the extension's Island would; false when it means nothing now. */
  function use(key: IslandKey): boolean {
    const st = store.get().state;
    if (st.kind !== "candidates") return false;
    switch (key.key) {
      case "tab":
        step(key.shift ? -1 : 1);
        return true;
      case "left":
      case "right":
        if (!st.picking) return false;
        step(key.key === "left" ? -1 : 1);
        return true;
      case "digit":
        if (!st.picking || key.digit > st.candidates.length) return false;
        pick(key.digit - 1);
        return true;
      case "enter":
      case "space":
        if (st.highlight < 0) return false;
        pick(st.highlight, key.key === "space" ? " " : "");
        return true;
      case "esc":
        if (st.picking) leavePick();
        else dismiss();
        return true;
    }
  }

  /** A key the Island can't use any more (it hid meanwhile) goes back to the app. */
  function onKey(key: IslandKey) {
    if (!use(key)) void passKey(key).catch(() => {});
  }

  return { store, onField, onKey, pick, step, leavePick, dismiss, hide };
}

export type DesktopSession = ReturnType<typeof createDesktopSession>;
