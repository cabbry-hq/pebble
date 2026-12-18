import type { CaretRect } from "@/lib/field/caret";
import { markTakesSpace } from "@/lib/field/edit";
import { request } from "@/lib/messages";
import { matchSnippets, SNIPPET_MARK } from "@/lib/snippets";
import type { Candidate } from "@/lib/words/engine";
import { keyboardRows } from "@/lib/words/layout";
import {
  replaceBeforeCaret,
  setIsland,
  type FieldEvent,
  type IslandKey,
  type KeyLevel,
  type NativeField,
} from "~/native";
import { boxLang } from "./box-lang";
import { boxOf, edited, near, sameApp, sameText, wordAt } from "./fields";
import { createMarks, type MarkAtCaret } from "./marks";
import { coveredBelow } from "./placing";
import { giveBack } from "./rewrite-keys";
import { createRewrites } from "./rewrites";
import { createStore, DEFAULT_PREFS, type IslandStore } from "./store";

/** How long the overlay stays up after the Island hides, for its exit animation. */
const HIDE_AFTER = 400;
/** How long a note stays up. */
const MESSAGE_MS = 3500;

/** Code points, as most UI Automation providers count characters; the Rust side checks the selection reads what's expected, so a miscount fails safely. */
const units = (text: string) => Array.from(text).length;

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

  /** When the note on show went up: the write that brought one doesn't close it. */
  let notedAt = 0;
  /** A note that goes by itself, or when the writer types on. */
  const message = (text: string, tone: "error" | "info") => {
    clearTimeout(messageTimer);
    notedAt = Date.now();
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
      // Esc stops a Charge, and is kept from the app while Rewrites are on their way. Differs from the extension: they go on whatever box has focus (no box identity here).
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
    const picking = same && prev.state.kind === "candidates" && prev.state.picking;
    shownSeq = seq;
    shownMark = hit;
    store.set({
      state: {
        kind: "candidates",
        word: { word: hit.mark.text, start: 0, end: hit.mark.text.length },
        candidates: hit.mark.candidates,
        // Read again mid-pick, the Mark keeps the Candidate Tab or an arrow moved to.
        highlight: picking && prev.state.kind === "candidates" ? prev.state.highlight : hit.atEnd ? -1 : resting(),
        picking,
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
    const last = latest.field;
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
      // Differs from the extension (clicks pass through the overlay, so only a changed box tells): unchanged, the list stays.
      if (sameText(box, rewrites.source()) || sameText(box, before)) return sync();
      return hide();
    }
    // Typing on closes a note, as in the browser; the write that brought one arrives within moments.
    if (kind === "message" && field && edited(last, field) && Date.now() - notedAt > 500) hide();
    const mark = field && marks.at(field);
    if (mark) return showMark(event.seq, mark);
    unmarked = event.seq;
    const { prefs } = store.get();
    if (!field || !prefs.candidates || prefs.offIn.includes(field.app)) return hideCandidates();
    // As in the browser, only typing looks a word up: a caret moved by an arrow or a click keeps
    // the Candidates on the word they're for and closes them anywhere else.
    if (!edited(last, field)) {
      const { state, anchor } = store.get();
      const stays = state.kind === "candidates" && anchor && field.anchor && near(anchor, field.anchor);
      return stays ? undefined : hideCandidates();
    }
    const word = wordAt(field);
    if (!word) {
      if (dismissed?.app === field.app && dismissed.title === field.title) dismissed = null;
      return hideCandidates();
    }
    if (dismissed && dismissed.app === field.app && dismissed.title === field.title) {
      const there = near(dismissed.at, word.at) || (word.start !== null && word.start === dismissed.start);
      if (!there || !word.word.startsWith(dismissed.word)) dismissed = null;
      else return hideCandidates();
    }
    // Candidates first show once typing pauses (`suggestDelayMs`); showing, they follow every key.
    if (store.get().state.kind !== "candidates" && prefs.suggestDelay > 0) {
      await new Promise((done) => setTimeout(done, prefs.suggestDelay));
      if (mine !== lookup) return;
    }
    if (word.snippet) {
      const matches = matchSnippets(word.word.slice(SNIPPET_MARK.length), store.get().prefs.snippets);
      if (!matches.length) return hideCandidates();
      const list: Candidate[] = matches.map((sn) => ({ word: sn.text, kind: "snippet", trigger: sn.trigger }));
      return showCandidates(event.seq, { ...field, anchor: word.at }, word.word, list);
    }
    let result;
    try {
      result = await request("words:analyze", { word: word.word, lang: boxLang(field), layout: await keyboardRows() });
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
    showCandidates(event.seq, field, word.word, result.candidates);
  }

  /** Candidates go when the word does. Differs from the extension: Esc doesn't close a note (not wired in Rust yet). */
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
        replaceBeforeCaret(
          shownSeq,
          units(shown.before),
          shown.mark.text,
          c.word + (markTakesSpace(shown.atEnd, latest.field?.after ?? "") ? suffix : ""),
          false,
          units(shown.after),
        )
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
    const start = (f && wordAt(f)?.start) ?? null;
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
    if (!use(key)) void giveBack(key, () => store.get().state.kind === "composer" || rewrites.tapped());
  }

  return { store, rewrites, marks, onField, onKey, pick, step, leavePick, dismiss, hide };
}

export type DesktopSession = ReturnType<typeof createDesktopSession>;
