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
import { boxLang } from "./box-lang";
import { createMarks, type MarkAtCaret } from "./marks";
import { coveredBelow } from "./placing";
import { createRewrites } from "./rewrites";
import { createStore, DEFAULT_PREFS, type IslandStore } from "./store";

/** How long the overlay stays up after the Island hides, for its exit animation. */
const HIDE_AFTER = 400;
/** How long a note stays up. */
const MESSAGE_MS = 3500;

/** Code points, as most UI Automation providers count characters; the Rust side checks the selection reads what's expected, so a miscount fails safely. */
const units = (text: string) => Array.from(text).length;

const near = (a: CaretRect, b: CaretRect) => Math.abs(a.left - b.left) < 1 && Math.abs(a.top - b.top) < 1;

/** The same text either side of the caret: nothing was typed and the caret didn't move. */
const sameText = (a: NativeField | null, b: NativeField | null) =>
  !!a && !!b && a.app === b.app && a.before === b.before && a.after === b.after;

/** Both in one app: Rewrites and their keys stay with the app they came from. */
const sameApp = (a: NativeField | null, b: NativeField | null) => !!a && !!b && a.app === b.app;
/** The box an event is about, its text out of date or not (`stale`). */
const boxOf = (e: FieldEvent) => e.field ?? e.stale ?? null;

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
    covers: [],
    preferAbove: false,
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
  /**
   * A word the writer dismissed with Esc: not offered again until it changes. It's known by its box,
   * where it starts in the box's text, and where on screen (the window moves, the text may scroll),
   * so another app in between, a full-screen exit or a scroll doesn't bring it back.
   */
  let dismissed: { app: string; title: string; start: number | null; at: CaretRect; word: string } | null = null;
  /** What Rust last heard, and whether the overlay is up. */
  let sent = "none false";
  let shown = false;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let messageTimer: ReturnType<typeof setTimeout> | undefined;
  /** The last field whose caret was in no Mark on show: one placed after it (a long body is measured a part at a time) may still open. */
  let unmarked = -1;
  /** Marks in the box; the overlay stays up while any show. */
  const marks = createMarks(
    store,
    () => sync(),
    () => {
      const st = store.get().state;
      const open = st.kind === "hidden" || (st.kind === "candidates" && !st.mark && !st.picking);
      const hit = open && latest.seq === unmarked && latest.field && marks.at(latest.field);
      if (hit) showMark(latest.seq, hit);
    },
  );
  /** The Mark the Candidates on show are for, and its text either side of the caret then. */
  let shownMark: MarkAtCaret | null = null;
  /** The newest field in the app the Rewrites came from: what a kept one comes back to. */
  let home: NativeField | null = null;

  const hide = () => {
    clearTimeout(messageTimer);
    rewrites.reset();
    store.set({ state: { kind: "hidden" } });
  };

  /** A note that goes by itself. */
  const message = (text: string, tone: "error" | "info") => {
    clearTimeout(messageTimer);
    store.set({ state: { kind: "message", text, tone } });
    messageTimer = setTimeout(() => {
      if (store.get().state.kind === "message") store.set({ state: { kind: "hidden" } });
    }, MESSAGE_MS);
  };

  const rewrites = createRewrites({
    store,
    // A box whose text is out of date still takes a Charge.
    field: () => boxOf(latest),
    anchorAtCaret() {
      const now = store.get();
      if (now.state.kind !== "hidden") return;
      const f = boxOf(latest);
      store.set({ anchor: f?.caret ?? f?.anchor ?? now.anchor, anchorTick: now.anchorTick + 1 });
    },
    hide,
    message,
  });

  /** Where the highlight rests outside Pick Mode: on the first Candidate with "Select the first suggestion". */
  const resting = () => (store.get().prefs.autoSelect ? 0 : -1);

  const tell = (level: KeyLevel, count: number, seq: number, visible: boolean) =>
    void setIsland({ level, count, seq, visible }).catch(() => {});

  /** Tell Rust which keys to keep and whether the overlay is needed. */
  function sync() {
    const st = store.get().state;
    let level: KeyLevel = "none";
    let count = 0;
    let seq = shownSeq;
    if (st.kind === "candidates") {
      level = st.picking ? "picking" : st.highlight >= 0 ? "selected" : "offering";
      count = Math.min(st.candidates.length, 9);
    } else if (!sameApp(boxOf(latest), rewrites.source())) {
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
    const visible = st.kind !== "hidden" || marks.visible();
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
  // Grammarly's card, or the app's own, under the word: the Island opens above the line.
  store.subscribe(() => {
    const { anchor, covers, preferAbove } = store.get();
    const above = coveredBelow(anchor, covers);
    if (above !== preferAbove) store.set({ preferAbove: above });
  });
  // The Mark the Island was open for goes back to looking like the others.
  store.subscribe(() => {
    const st = store.get().state;
    if (st.kind !== "candidates" || !st.mark) marks.setActive(null);
  });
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
        highlight: resting(),
        picking: false,
      },
      anchor: f.anchor,
      anchorTick: sameWord ? prev.anchorTick : prev.anchorTick + 1,
    });
  }

  /** The caret went into a Mark: its Candidates, at its first line. */
  function showMark(seq: number, hit: MarkAtCaret) {
    const prev = store.get();
    const same = prev.state.kind === "candidates" && prev.state.mark === hit.mark;
    shownSeq = seq;
    shownMark = hit;
    store.set({
      state: {
        kind: "candidates",
        word: { word: hit.mark.text, start: 0, end: hit.mark.text.length },
        candidates: hit.mark.candidates,
        highlight: resting(),
        picking: same && prev.state.kind === "candidates" ? prev.state.picking : false,
        mark: hit.mark,
        via: "caret",
      },
      anchor: hit.anchor,
      anchorTick: same ? prev.anchorTick : prev.anchorTick + 1,
    });
    marks.setActive(hit.mark);
  }

  async function onField(event: FieldEvent) {
    marks.onField(event);
    let before = boxOf(latest);
    latest = event;
    const mine = ++lookup;
    const field = event.field;
    // Where Rewrites belong, a box whose text is out of date still counts; Candidates and Marks need `field`.
    const box = boxOf(event);
    const there = sameApp(box, rewrites.source());
    if (there) {
      if (rewrites.left()) {
        // Back in the app a Rewrite was left in: it shows again, as it stands now.
        hide();
        rewrites.back();
        before = home;
      }
      home = box;
    }
    const kind = store.get().state.kind;
    const listed = kind === "rewrites" || kind === "connect";
    if (!there && (listed || (kind === "generating" && box))) {
      // Rewrites are for the app they came from. Elsewhere they go on off the Island until the
      // writer is back, and this box gets its own Candidates; with no box at all, one on its way stays up.
      rewrites.leave();
    } else if (rewrites.busy()) {
      return sync();
    } else if (listed) {
      // Unchanged, the list stays (and its keys, for this field's new number); typing or a click closes it.
      if (sameText(box, rewrites.source()) || sameText(box, before)) return sync();
      return hide();
    }
    const mark = field && marks.at(field);
    if (mark) return showMark(event.seq, mark);
    unmarked = event.seq;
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
      if (dismissed?.app === field.app && dismissed.title === field.title) dismissed = null;
      return hideCandidates();
    }
    // `before` is a window that slides as the text grows, so a word is known by where it starts.
    const start = field.offset === null ? null : field.offset - (field.before.length - hit.start);
    if (dismissed && dismissed.app === field.app && dismissed.title === field.title) {
      const there = near(dismissed.at, field.anchor) || (start !== null && start === dismissed.start);
      if (!there || !hit.word.startsWith(dismissed.word)) dismissed = null;
      else return hideCandidates();
    }
    let result;
    try {
      result = await request("words:analyze", { word: hit.word, lang: boxLang(field), layout: await keyboardRows() });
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
    // A Snippet goes through the clipboard: it may span lines.
    const snippet = c.kind === "snippet";
    const shown = st.mark && shownMark?.mark === st.mark ? shownMark : null;
    const done = shown
      ? // A Mark's fix replaces its span, which the caret is somewhere in.
        replaceBeforeCaret(shownSeq, units(shown.before), shown.mark.text, c.word, false, units(shown.after))
      : replaceBeforeCaret(shownSeq, units(st.word.word), st.word.word, c.word + suffix, snippet);
    void done.catch((error: unknown) => message(error instanceof Error ? error.message : String(error), "error"));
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
    if (st.kind === "candidates") store.set({ state: { ...st, picking: false, highlight: resting() } });
  }

  /** The word on show, as `dismissed` keeps it. */
  function dismissal(at: CaretRect, word: string): NonNullable<typeof dismissed> {
    const f = latest.field;
    const hit = f && wordBefore(f.before + f.after, f.before.length);
    const start = f && f.offset !== null && hit ? f.offset - (f.before.length - hit.start) : null;
    return { app: f?.app ?? "", title: f?.title ?? "", start, at, word };
  }

  function dismiss() {
    const { state, anchor } = store.get();
    if (state.kind === "candidates" && state.mark) marks.ignore(state.mark);
    else if (state.kind === "candidates" && anchor) dismissed = dismissal(anchor, state.word.word);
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

  return { store, rewrites, marks, onField, onKey, pick, step, leavePick, dismiss, hide };
}

export type DesktopSession = ReturnType<typeof createDesktopSession>;
