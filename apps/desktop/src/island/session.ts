import { wordBefore } from "@/lib/field/edit";
import { request } from "@/lib/messages";
import { keyboardRows } from "@/lib/words/layout";
import { replaceBeforeCaret, setKeyLevel, type IslandKey, type KeyLevel, type NativeField } from "~/native";
import { createStore, type IslandStore } from "./store";

/**
 * The desktop Island's working state: the native side reports the field after
 * each key, this looks the word up and shows Candidates, and keys the hook
 * kept come back here. Milestone 2 does Candidates only.
 */
export function createDesktopSession() {
  const store: IslandStore = createStore({ state: { kind: "hidden" }, anchor: null, anchorTick: 0 });
  let seq = 0;
  /** A word the writer dismissed with Esc: not offered again until the word changes. */
  let dismissed: { start: number; word: string } | null = null;
  let level: KeyLevel = "none";

  const hide = () => store.set({ state: { kind: "hidden" } });

  // The hook keeps keys from the app only while there's something to pick.
  store.subscribe(() => {
    const st = store.get().state;
    const next: KeyLevel = st.kind !== "candidates" ? "none" : st.picking ? "picking" : "offering";
    if (next === level) return;
    level = next;
    void setKeyLevel(next).catch(() => {});
  });

  async function onField(field: NativeField | null) {
    const mine = ++seq;
    if (!field?.anchor) return hide();
    const caret = field.before.length;
    const hit = wordBefore(field.before + field.after, caret);
    if (!hit || hit.word.length < 2) {
      dismissed = null;
      return hide();
    }
    if (dismissed && (dismissed.start !== hit.start || !hit.word.startsWith(dismissed.word))) dismissed = null;
    if (dismissed) return;
    let result;
    try {
      result = await request("words:analyze", { word: hit.word, lang: undefined, layout: await keyboardRows() });
    } catch {
      return;
    }
    if (mine !== seq) return;
    if (!result.candidates.length) return hide();
    const prev = store.get();
    const sameWord = prev.state.kind === "candidates" && prev.state.word.start === hit.start;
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

  function pick(index: number) {
    const st = store.get().state;
    if (st.kind !== "candidates") return;
    const c = st.candidates[index];
    if (!c) return;
    hide();
    // Code points, as most UI Automation providers count characters; the Rust
    // side checks the selection reads the word, so a miscount fails safely.
    void replaceBeforeCaret(Array.from(st.word.word).length, st.word.word, c.word).catch((error: unknown) => {
      store.set({
        state: { kind: "message", text: error instanceof Error ? error.message : String(error), tone: "error" },
      });
    });
  }

  function step(delta: 1 | -1) {
    const st = store.get().state;
    if (st.kind !== "candidates") return;
    const n = st.candidates.length;
    const from = st.picking || st.highlight >= 0 ? st.highlight : delta === 1 ? -1 : 0;
    store.set({ state: { ...st, picking: true, step: delta, highlight: (from + delta + n) % n } });
  }

  function dismiss() {
    const st = store.get().state;
    if (st.kind === "candidates") dismissed = { start: st.word.start, word: st.word.word };
    hide();
  }

  function onKey(key: IslandKey) {
    const st = store.get().state;
    if (st.kind !== "candidates") return;
    switch (key.key) {
      case "tab":
        return step(key.shift ? -1 : 1);
      case "digit":
        return pick(key.digit - 1);
      case "enter":
      case "space":
        return st.highlight >= 0 ? pick(st.highlight) : undefined;
      case "esc":
        return st.picking ? store.set({ state: { ...st, picking: false, highlight: -1 } }) : dismiss();
    }
  }

  return { store, onField, onKey, pick, step, dismiss, hide };
}

export type DesktopSession = ReturnType<typeof createDesktopSession>;
