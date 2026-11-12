import type { CaretRect } from "@/lib/field/caret";
import { wordBefore } from "@/lib/field/edit";
import { request } from "@/lib/messages";
import { matchSnippets, SNIPPET_MARK } from "@/lib/snippets";
import type { Candidate } from "@/lib/words/engine";
import { keyboardRows } from "@/lib/words/layout";
import {
  passKey,
  replaceBeforeCaret,
  setIsland,
  type FieldEvent,
  type IslandKey,
  type KeyLevel,
  type NativeField,
} from "~/native";
import { createRewrites } from "./rewrites";
import { createStore, DEFAULT_PREFS, type IslandStore } from "./store";

/** How long the overlay stays up after the Island hides, for its exit animation. */
const HIDE_AFTER = 400;
/** How long a note stays up. */
const MESSAGE_MS = 3500;

const near = (a: CaretRect, b: CaretRect) => Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1;

/** The same text either side of the caret: nothing was typed and the caret didn't move. */
const sameText = (a: NativeField | null, b: NativeField | null) =>
  !!a && !!b && a.app === b.app && a.before === b.before && a.after === b.after;

/** Both in one app: Rewrites and their keys stay with the app they came from. */
const sameApp = (a: NativeField | null, b: NativeField | null) => !!a && !!b && a.app === b.app;

/**
 * `;name` right before the caret: a Snippet's name, which takes digits as the
 * spelling word doesn't. The mark counts only at the start of a word.
 */
function snippetBefore(f: NativeField): string | null {
  if (/^[\p{L}\p{N}]/u.test(f.after)) return null; // mid-name
  const hit = /(?:^|[\s([{"'“‘])(;[\p{L}\p{N}]{1,24})$/u.exec(f.before);
  return hit ? hit[1] : null;
}

/**
 * The desktop Island's working state: the native side reports the field after
 * each key, this looks the word up and shows Candidates (or Snippets), and keys
 * the hook kept come back here. Charges, the Composer and Rewrites are in
 * `rewrites.ts`.
 */
export function createDesktopSession() {
  const store: IslandStore = createStore({
    state: { kind: "hidden" },
    anchor: null,
    anchorTick: 0,
    prefs: DEFAULT_PREFS,
    styles: [],
    styleId: undefined,
    history: [],
  });
  /** The newest field Rust reported, and its number. */
  let latest: FieldEvent = { seq: 0, field: null };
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
  let messageTimer: ReturnType<typeof setTimeout> | undefined;

  const hide = () => {
    clearTimeout(messageTimer);
    rewrites.reset();
    store.set({ state: { kind: "hidden" } });
  };

  const rewrites = createRewrites({
    store,
    field: () => latest.field,
    anchorAtCaret() {
      const now = store.get();
      if (now.state.kind !== "hidden") return;
      const f = latest.field;
      store.set({ anchor: f?.caret ?? f?.anchor ?? now.anchor, anchorTick: now.anchorTick + 1 });
    },
    hide,
    message(text, tone) {
      clearTimeout(messageTimer);
      store.set({ state: { kind: "message", text, tone } });
      messageTimer = setTimeout(() => {
        if (store.get().state.kind === "message") store.set({ state: { kind: "hidden" } });
      }, MESSAGE_MS);
    },
  });

  const tell = (level: KeyLevel, count: number, seq: number, visible: boolean) =>
    void setIsland({ level, count, seq, visible }).catch(() => {});

  /** Tell Rust which keys to keep and whether the overlay is needed. */
  function sync() {
    const st = store.get().state;
    let level: KeyLevel = "none";
    let count = 0;
    let seq = shownSeq;
    if (st.kind === "candidates") {
      level = st.picking ? "picking" : "offering";
      count = Math.min(st.candidates.length, 9);
    } else if (!sameApp(latest.field, rewrites.source())) {
      // Elsewhere (another app, or no text box) the keys stay with the app.
    } else if (st.kind === "rewrites" || st.kind === "connect") {
      // Kept for the field as it is now: the Rewrites stay up while it's unchanged.
      level = "rewrites";
      count = st.kind === "rewrites" ? Math.min(st.rewrites.length, 9) : 0;
      seq = latest.seq;
    } else if (st.kind === "charging" || st.kind === "generating") {
      // Esc stops it, whatever the box does meanwhile.
      level = "escape";
      seq = latest.seq;
    }
    const visible = st.kind !== "hidden";
    const now = level === "none" ? `none ${visible}` : `${level} ${count} ${seq}`;
    if (now === sent) return;
    sent = now;
    clearTimeout(hideTimer);
    if (visible) {
      shown = true;
      tell(level, count, seq, true);
    } else if (!shown) {
      tell("none", 0, seq, false);
    } else {
      tell("none", 0, seq, true);
      hideTimer = setTimeout(() => {
        shown = false;
        tell("none", 0, seq, false);
      }, HIDE_AFTER);
    }
  }
  store.subscribe(sync);
  // A reloaded webview starts here: whatever an earlier one asked Rust to keep is let go.
  tell("none", 0, 0, false);

  function showCandidates(seq: number, f: NativeField, word: string, candidates: Candidate[]) {
    const prev = store.get();
    shownSeq = seq;
    const sameWord = prev.state.kind === "candidates" && prev.anchor !== null && near(prev.anchor, f.anchor!);
    const caret = f.before.length;
    store.set({
      state: {
        kind: "candidates",
        word: { word, start: caret - word.length, end: caret },
        candidates,
        highlight: -1,
        picking: false,
      },
      anchor: f.anchor,
      anchorTick: sameWord ? prev.anchorTick : prev.anchorTick + 1,
    });
  }

  async function onField(event: FieldEvent) {
    const before = latest.field;
    latest = event;
    const mine = ++lookup;
    const kind = store.get().state.kind;
    if (rewrites.busy()) {
      // A Rewrite on its way is for the app it came from: going to another one calls it off.
      if (kind === "generating" && event.field && !sameApp(event.field, rewrites.source())) return hide();
      return sync();
    }
    if (kind === "rewrites" || kind === "connect") {
      // Unchanged, the list stays (and its keys, for this field's new number); typing or a click closes it.
      if (sameText(event.field, rewrites.source()) || sameText(event.field, before)) return sync();
      return hide();
    }
    const field = event.field;
    const { prefs } = store.get();
    if (!field || !prefs.candidates || prefs.offIn.includes(field.app)) return hideCandidates();
    const snippet = snippetBefore(field);
    // A name ending in a digit isn't a word to Rust, so it may only know where the caret is.
    const snippetAt = field.anchor ?? field.caret;
    if (snippet && snippetAt) {
      const matches = matchSnippets(snippet.slice(SNIPPET_MARK.length), prefs.snippets);
      if (!matches.length) return hideCandidates();
      const list: Candidate[] = matches.map((sn) => ({ word: sn.text, kind: "snippet", trigger: sn.trigger }));
      return showCandidates(event.seq, { ...field, anchor: snippetAt }, snippet, list);
    }
    if (!field.anchor) return hideCandidates();
    const hit = wordBefore(field.before + field.after, field.before.length);
    if (!hit || hit.word.length < 2) {
      dismissed = null;
      return hideCandidates();
    }
    // `before` is a window that slides as the text grows, so a word is known by where it starts on screen.
    if (dismissed && !(near(dismissed.at, field.anchor) && hit.word.startsWith(dismissed.word))) dismissed = null;
    if (dismissed) return hideCandidates();
    let result;
    try {
      result = await request("words:analyze", { word: hit.word, lang: undefined, layout: await keyboardRows() });
    } catch {
      return;
    }
    // Meanwhile a Charge may have brought Rewrites, which a late word mustn't replace.
    const now = store.get().state.kind;
    if (mine !== lookup || rewrites.busy() || !["hidden", "candidates", "message"].includes(now)) return;
    // Or Pebble was paused, or turned off here, while the word was looked up.
    const { prefs: current } = store.get();
    if (!current.candidates || current.offIn.includes(field.app)) return hideCandidates();
    if (!result.candidates.length) return hideCandidates();
    showCandidates(event.seq, field, hit.word, result.candidates);
  }

  /** Candidates go when the word does; a note or Rewrites stay until their own end. */
  function hideCandidates() {
    const kind = store.get().state.kind;
    if (kind === "candidates" || kind === "learn") hide();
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
    // A Snippet goes through the clipboard: it may span lines.
    const snippet = c.kind === "snippet";
    void replaceBeforeCaret(shownSeq, Array.from(st.word.word).length, st.word.word, c.word + suffix, snippet).catch(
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
    if (state.kind === "composer") return rewrites.cancelComposer();
    hide();
  }

  /** Act on a kept key, as the extension's Island would; false when it means nothing now. */
  function use(key: IslandKey): boolean {
    const st = store.get().state;
    if (st.kind !== "candidates") return rewrites.use(key);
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
      default:
        return false;
    }
  }

  /** A key the Island can't use any more (it hid meanwhile) goes back to the app. */
  function onKey(key: IslandKey) {
    if (!use(key)) void passKey(key).catch(() => {});
  }

  return { store, rewrites, onField, onKey, pick, step, leavePick, dismiss, hide };
}

export type DesktopSession = ReturnType<typeof createDesktopSession>;
