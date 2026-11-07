import { useCallback, useEffect, useRef, useState } from "react";
import { browser } from "#imports";
import { contextAlive, quietly } from "@/lib/extension-context";
import type { CaretRect } from "@/lib/field/caret";
import { fieldFor, focusedEditable, type Field, type TargetText, type WordAtCaret } from "@/lib/field/field";
import { MAX_TARGET_CHARS, request, REWRITE_PORT, type RewriteEvent, type RewriteRequest } from "@/lib/messages";
import { FREE_LIMITS } from "@/lib/pro/plan";
import { pageHost } from "@/lib/sites";
import { matchSnippets, SNIPPET_MARK } from "@/lib/snippets";
import * as settings from "@/lib/storage";
import type { Candidate } from "@/lib/words/engine";
import type { IslandState } from "./state";
import { tipSignal } from "./tips";

/** How long the second Esc has to offer "Learn this word". */
const LEARN_WINDOW_MS = 2500;
const MESSAGE_MS = 3500;
/**
 * Candidates first appear only once typing pauses this long, so the Island
 * doesn't flash up mid-word for every half-typed prefix. Once it's showing,
 * it updates on every keystroke.
 */
const SETTLE_MS = 280;
/** How long the Charge key must stay down, alone, before the Charge shows. */
const ALT_SETTLE_MS = 100;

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
  chargeKey: settings.ChargeKey;
  /** A word was just dismissed: a second Esc offers to learn it. */
  learnable: boolean;
  /** The site keeps Tab and Esc for its fields (site rule): pick by clicking. */
  noKeys: boolean;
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
  /** Accept the highlighted Candidate; `then` runs after (Space lets the key through). */
  acceptHighlighted(suffix?: string): void;
  leavePickMode(): void;
  dismiss(): void;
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
  applyRewrite(index: number, mode?: settings.WritingMode, linger?: number): Promise<boolean>;
  /** The Styles the Composer switches between (free: the first two). */
  styles: { id: string; name: string }[];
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

const isPrintable = (e: KeyboardEvent) => e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;

function matchesChargeKey(e: KeyboardEvent, key: settings.ChargeKey): boolean {
  if (key === "AltRight") return e.code === "AltRight";
  if (key === "Control") return e.key === "Control";
  return e.key === "Alt" || e.key === "AltGraph";
}

/** Only the Charge key itself may be down; Alt+Tab, Ctrl+C and friends are not a Charge. */
function onlyChargeKeyHeld(e: KeyboardEvent, key: settings.ChargeKey): boolean {
  if (key === "Control") return !e.altKey && !e.metaKey && !e.shiftKey;
  return !e.ctrlKey && !e.metaKey && !e.shiftKey;
}

/** Kept short: a note is one line of the Island. */
const TOO_LONG = (n: number) =>
  `${n.toLocaleString()} characters is too long. Select up to ${MAX_TARGET_CHARS.toLocaleString()}.`;

/**
 * `;name` at the caret: the word widened over the mark, so a Snippet replaces
 * both. The mark counts only at the start of a word (not in "a;b" or code).
 */
/**
 * `;name` right before the caret, read on its own: Snippet names take digits,
 * which the spelling word at the caret leaves out.
 */
function snippetAtCaret(f: Field): WordAtCaret | null {
  let text: string;
  let caret: number;
  let node: Text | undefined;
  if (f.el instanceof HTMLInputElement || f.el instanceof HTMLTextAreaElement) {
    const { selectionStart: s, selectionEnd: e } = f.el;
    if (s === null || s !== e) return null;
    [text, caret] = [f.el.value, s];
  } else {
    const sel = window.getSelection();
    const anchor = sel?.anchorNode;
    if (!sel?.isCollapsed || !anchor || anchor.nodeType !== Node.TEXT_NODE || !f.el.contains(anchor)) return null;
    [text, caret, node] = [anchor.textContent ?? "", sel.anchorOffset, anchor as Text];
  }
  if (caret < text.length && /[\p{L}\p{N}]/u.test(text[caret])) return null; // mid-name
  let start = caret;
  while (start > 0 && caret - start < 24 && /[\p{L}\p{N}]/u.test(text[start - 1])) start--;
  if (text[start - 1] !== SNIPPET_MARK) return null;
  const before = text[start - 2];
  if (before && !/[\s([{"'“‘]/u.test(before)) return null;
  return { word: text.slice(start - 1, caret), start: start - 1, end: caret, ...(node && { node }) };
}

/** The language the Field is written in, as the page marks it ("fr", "pt-BR"). */
function fieldLang(el: HTMLElement): string | undefined {
  return el.closest("[lang]")?.getAttribute("lang") || document.documentElement.lang || undefined;
}

/** Fields with their own dropdown of suggestions under them. */
function hasOwnSuggestions(el: HTMLElement | null): boolean {
  if (!el) return false;
  return (
    el.getAttribute("role") === "combobox" ||
    (el.getAttribute("aria-autocomplete") ?? "none") !== "none" ||
    el.hasAttribute("list")
  );
}

/** What the page is, for the model: its title and site. */
function pageContext(): string {
  return `${document.title} (${location.hostname})`;
}

/** A Style as the Composer lists it. A name of only spaces reads as no name. */
export function styleChoice(st: { id: string; name: string }): { id: string; name: string } {
  return { id: st.id, name: st.name.trim() || "Untitled" };
}

export function useIsland(shadowHost: HTMLElement, options: { noKeys?: boolean } = {}): IslandController {
  const [state, setStateRaw] = useState<IslandState>({ kind: "hidden" });
  const [anchorTick, setAnchorTick] = useState(0);
  /** Over a box with its own suggestions (a search box), the Island opens above it. */
  const [preferAbove, setPreferAbove] = useState(false);
  const viewportListeners = useRef(new Set<(resized: boolean) => void>());
  const onViewportChange = useCallback((listener: (resized: boolean) => void) => {
    viewportListeners.current.add(listener);
    return () => void viewportListeners.current.delete(listener);
  }, []);
  const [enabled, setEnabled] = useState(true);
  const [history, setHistory] = useState<string[]>([]);
  const [learnable, setLearnable] = useState(false);
  const [chargeKey, setChargeKey] = useState<settings.ChargeKey>("Alt");
  const [highlightChanges, setHighlightChanges] = useState(true);
  const learnTimer = useRef<number | undefined>(undefined);
  const [styles, setStyles] = useState<{ id: string; name: string }[]>([]);
  const [styleId, setStyleIdState] = useState<string | undefined>(undefined);
  const styleIdRef = useRef<string | undefined>(undefined);
  /** The Style a Composer starts on here: this site's, else the default. */
  const homeStyle = useRef<string | undefined>(undefined);
  const snippets = useRef<settings.Snippet[]>([]);
  const styleMenuClose = useRef<(() => void) | null>(null);
  const chooseStyle = useCallback((id: string | undefined) => {
    styleIdRef.current = id;
    setStyleIdState(id);
  }, []);

  const stateRef = useRef(state);
  const setState = useCallback((next: IslandState) => {
    stateRef.current = next;
    setStateRaw(next);
  }, []);

  const field = useRef<Field | null>(null);
  const anchorFn = useRef<() => CaretRect | null>(() => null);
  const target = useRef<TargetText | null>(null);
  /** Where the Rewrite applied with the list left open now sits, to swap the next one in. */
  const applied = useRef<TargetText | null>(null);
  const lastRequest = useRef<RewriteRequest | null>(null);
  const restoreSelection = useRef<(() => void) | null>(null);
  const port = useRef<ReturnType<typeof browser.runtime.connect> | null>(null);
  const analyzeSeq = useRef(0);
  const dismissed = useRef<{ word: string; start: number; at: number } | null>(null);
  /**
   * A Charge in progress. For its first ALT_SETTLE_MS it is only pending (no
   * pill yet), so a combination like Alt+Tab or Alt+D can cancel it unseen.
   */
  const charge = useRef<{
    timer: number;
    show: number | undefined;
    started: number;
    before: IslandState;
    fired: boolean;
  } | null>(null);
  const messageTimer = useRef<number | undefined>(undefined);
  const prefs = useRef<{
    chargeKey: settings.ChargeKey;
    chargeMs: number;
    candidates: boolean;
    rewrites: boolean;
    writingMode: settings.WritingMode;
    autoSelect: boolean;
    closeAfter: settings.WritingMode[];
  }>({
    chargeKey: "Alt",
    chargeMs: 1000,
    candidates: true,
    rewrites: true,
    writingMode: "replace",
    autoSelect: false,
    closeAfter: [],
  });
  /** Where the highlight rests outside Pick Mode. */
  const restingHighlight = useCallback(() => (prefs.current.autoSelect ? 0 : -1), []);
  /** The Rewrites a Composer was opened over, so it can go back to them. */
  const refineFrom = useRef<Extract<IslandState, { kind: "rewrites" }> | null>(null);
  /** Alt over Rewrites waits briefly, so Alt+Tab and friends don't open the Composer. */
  const altOverRewrites = useRef<number | undefined>(undefined);
  const enabledRef = useRef(true);
  /** The last input in the Field: typed by the writer (trusted), and what it added. */
  const lastInput = useRef<{ trusted: boolean; data: string | null }>({ trusted: false, data: null });

  // ---- helpers ------------------------------------------------------------
  const stopStream = useCallback(() => {
    port.current?.disconnect();
    port.current = null;
  }, []);

  const hide = useCallback(() => {
    stopStream();
    styleMenuClose.current = null;
    window.clearTimeout(messageTimer.current);
    if (charge.current) {
      window.clearTimeout(charge.current.timer);
      window.clearTimeout(charge.current.show);
    }
    charge.current = null;
    applied.current = null;
    setState({ kind: "hidden" });
  }, [setState, stopStream]);

  // ---- settings -----------------------------------------------------------
  useEffect(() => {
    const host = pageHost();
    // Each change starts a read of every setting. Reads can finish out of order
    // (the first waits on storage items' init), so only the newest one applies.
    let latest = 0;
    const sync = async () => {
      latest += 1;
      const mine = latest;
      const [
        [key, ms, sites, hist, candidates, rewrites, highlight, mode, autoSelect, closeAfter],
        [allStyles, defaultStyle, siteStyles, license, allSnippets],
      ] = await Promise.all([
        Promise.all([
          settings.chargeKey.getValue(),
          settings.chargeMs.getValue(),
          settings.disabledSites.getValue(),
          settings.instructionHistory.getValue(),
          settings.candidatesEnabled.getValue(),
          settings.rewritesEnabled.getValue(),
          settings.highlightChanges.getValue(),
          settings.writingMode.getValue(),
          settings.autoSelectFirst.getValue(),
          settings.closeRewritesAfter.getValue(),
        ]),
        Promise.all([
          settings.styles.getValue(),
          settings.defaultStyleId.getValue(),
          settings.siteStyles.getValue(),
          settings.license.getValue(),
          settings.snippets.getValue(),
        ]),
      ]);
      if (mine !== latest) return;
      // Free: the first Styles and Snippets work; the rest wait for Pro.
      const paid = license.paid;
      const choices = (paid ? allStyles : allStyles.slice(0, FREE_LIMITS.styles)).map(styleChoice);
      const site = paid ? siteStyles[host] : undefined;
      homeStyle.current = (
        choices.find((c) => c.id === site) ??
        choices.find((c) => c.id === defaultStyle) ??
        choices[0]
      )?.id;
      setStyles(choices);
      snippets.current = paid ? allSnippets : allSnippets.slice(0, FREE_LIMITS.snippets);
      prefs.current = { chargeKey: key, chargeMs: ms, candidates, rewrites, writingMode: mode, autoSelect, closeAfter };
      setChargeKey(key);
      setHighlightChanges(highlight);
      if (!candidates && stateRef.current.kind === "candidates") setState({ kind: "hidden" });
      enabledRef.current = !sites.includes(host);
      setEnabled(enabledRef.current);
      // Off here: nothing stays up (or keeps its keys), except the "Off on…" note.
      const now = stateRef.current.kind;
      if (!enabledRef.current && now !== "hidden" && now !== "message") hide();
      setHistory(hist);
    };
    void sync();
    const unwatch = [
      settings.chargeKey.watch(sync),
      settings.chargeMs.watch(sync),
      settings.disabledSites.watch(sync),
      settings.instructionHistory.watch(sync),
      settings.candidatesEnabled.watch(sync),
      settings.rewritesEnabled.watch(sync),
      settings.highlightChanges.watch(sync),
      settings.writingMode.watch(sync),
      settings.autoSelectFirst.watch(sync),
      settings.closeRewritesAfter.watch(sync),
      settings.styles.watch(sync),
      settings.defaultStyleId.watch(sync),
      settings.siteStyles.watch(sync),
      settings.license.watch(sync),
      settings.snippets.watch(sync),
    ];
    return () => unwatch.forEach((u) => quietly(u));
  }, [hide, setState]);

  const showMessage = useCallback(
    (text: string, tone: "error" | "info") => {
      window.clearTimeout(messageTimer.current);
      setState({ kind: "message", text, tone });
      messageTimer.current = window.setTimeout(() => {
        if (stateRef.current.kind === "message") setState({ kind: "hidden" });
      }, MESSAGE_MS);
    },
    [setState],
  );

  /** The Island points somewhere new: place it again, above a box that suggests on its own. */
  const reanchor = useCallback((f: Field | null) => {
    setAnchorTick((t) => t + 1);
    setPreferAbove(hasOwnSuggestions(f?.el ?? null));
  }, []);

  /**
   * Keep the Island where it is now, relative to the Field rather than the
   * caret, so it scrolls with the page but ignores the caret moving under it.
   */
  const pinAnchorToField = useCallback((f: Field) => {
    const r = anchorFn.current();
    if (!r) return;
    const box = f.el.getBoundingClientRect();
    const dx = r.left - box.left;
    const dy = r.top - box.top;
    anchorFn.current = () => {
      const now = f.el.getBoundingClientRect();
      return { left: now.left + dx, top: now.top + dy, height: r.height };
    };
  }, []);

  /**
   * Point the Island at the caret, but only when it is opening. Within one
   * visible session the anchor stays put (a Charge, then Rewrites, the Composer,
   * Rewrites again), so the shape changes in place instead of jumping. The caret
   * is read once and pinned to the Field: read live, it would follow focus into
   * the Composer, where the Field has no caret and the Island fell back to the
   * box's corner.
   */
  const anchorAtCaret = useCallback(() => {
    if (stateRef.current.kind !== "hidden") return;
    const f = field.current;
    anchorFn.current = () => f?.caretRect() ?? null;
    if (f) pinAnchorToField(f);
    reanchor(f);
  }, [pinAnchorToField, reanchor]);

  const analyze = useCallback(async () => {
    const f = field.current;
    if (!f || !enabledRef.current || !prefs.current.candidates) return;
    const s = stateRef.current.kind;
    if (s !== "hidden" && s !== "candidates" && s !== "learn") return;
    const seq = ++analyzeSeq.current;
    // Snippets only for what the writer typed: a page script setting the box's
    // text can't make the Island list them.
    const typed = lastInput.current;
    const found = typed.trusted ? snippetAtCaret(f) : null;
    const snippet = found && (!typed.data || found.word.endsWith(typed.data)) ? found : null;
    const word = snippet ?? f.wordAtCaret();
    if (!word || (!snippet && word.word.length < 2)) {
      if (s === "candidates") setState({ kind: "hidden" });
      return;
    }
    const d = dismissed.current;
    if (d && (d.start !== word.start || !word.word.startsWith(d.word))) dismissed.current = null;
    if (dismissed.current) return;
    const show = (at: WordAtCaret, list: Candidate[]) => {
      const prev = stateRef.current;
      const sameWord = prev.kind === "candidates" && prev.word.start === at.start;
      anchorFn.current = () => {
        const r = f.wordRect(at);
        if (!r || !hasOwnSuggestions(f.el)) return r;
        // Over a search box, sit just outside the box, not on its text line.
        const box = f.el.getBoundingClientRect();
        return { left: r.left, top: box.top, height: box.height };
      };
      if (!sameWord) reanchor(f);
      setState({ kind: "candidates", word: at, candidates: list, highlight: restingHighlight(), picking: false });
    };
    if (snippet) {
      const found = matchSnippets(snippet.word.slice(SNIPPET_MARK.length), snippets.current);
      if (found.length) {
        show(
          snippet,
          found.map((sn) => ({ word: sn.text, kind: "snippet", trigger: sn.trigger })),
        );
      } else if (s === "candidates") setState({ kind: "hidden" });
      return;
    }
    let result;
    try {
      result = await request("words:analyze", { word: word.word, lang: fieldLang(f.el) });
    } catch {
      return; // The extension reloaded under us; nothing useful to show.
    }
    if (seq !== analyzeSeq.current || field.current !== f) return;
    // The caret may have moved on while we asked: only show for where it is now.
    const at = f.wordAtCaret();
    if (!at || at.start !== word.start || at.word !== word.word || at.node !== word.node) return;
    const now = stateRef.current.kind;
    if (now !== "hidden" && now !== "candidates" && now !== "learn") return;
    if (!result.candidates.length) {
      if (now === "candidates") setState({ kind: "hidden" });
      return;
    }
    if (result.candidates.some((c) => c.kind === "correction"))
      tipSignal({ kind: "flagged", lang: fieldLang(f.el) ?? "" });
    show(word, result.candidates);
  }, [reanchor, restingHighlight, setState]);

  // ---- AI -------------------------------------------------------------------
  const startRequest = useCallback(
    async (req: RewriteRequest) => {
      stopStream();
      if (req.targetText.length > MAX_TARGET_CHARS) {
        anchorAtCaret();
        showMessage(TOO_LONG(req.targetText.length), "error");
        return;
      }
      lastRequest.current = req;
      anchorAtCaret();
      setState({ kind: "generating", rewrites: [], original: req.targetText });
      let status;
      try {
        status = await request("ai:status", null);
      } catch (error) {
        showMessage(error instanceof Error ? error.message : String(error), "error");
        return;
      }
      if (lastRequest.current !== req || stateRef.current.kind !== "generating") return;
      if (!status.ready) {
        setState({ kind: "connect", reason: status.reason });
        return;
      }
      let p: ReturnType<typeof browser.runtime.connect>;
      try {
        p = browser.runtime.connect({ name: REWRITE_PORT });
      } catch {
        showMessage("The extension was updated. Reload this page to use it.", "error");
        return;
      }
      port.current = p;
      p.onMessage.addListener((event: RewriteEvent) => {
        if (port.current !== p) return;
        if (event.type === "partial") {
          setState({ kind: "generating", rewrites: event.rewrites, original: req.targetText });
        } else if (event.type === "done") {
          port.current = null;
          p.disconnect();
          if (!event.rewrites.length) showMessage("The model returned nothing. Charge again.", "error");
          else setState({ kind: "rewrites", rewrites: event.rewrites, original: req.targetText, highlight: 0 });
        } else {
          port.current = null;
          p.disconnect();
          if (event.code === "not-configured" || event.code === "auth")
            setState({ kind: "connect", reason: event.message });
          else showMessage(event.message, "error");
        }
      });
      p.onDisconnect.addListener(() => {
        if (port.current !== p) return;
        port.current = null;
        if (stateRef.current.kind === "generating") showMessage("The request stopped. Charge again.", "error");
      });
      // A chrome.runtime.Port, not window.postMessage: it has no target origin.
      // oxlint-disable-next-line unicorn/require-post-message-target-origin
      p.postMessage(req);
    },
    [anchorAtCaret, setState, showMessage, stopStream],
  );

  const openComposer = useCallback(
    (from: IslandState | null, draft = "") => {
      const f = field.current;
      if (!f) return;
      const length = target.current?.text.length ?? 0;
      if (from?.kind !== "rewrites" && length > MAX_TARGET_CHARS) {
        // Say so now, not after an Instruction has been typed.
        anchorAtCaret();
        showMessage(TOO_LONG(length), "error");
        return;
      }
      if (!restoreSelection.current) restoreSelection.current = f.saveSelection();
      refineFrom.current = from?.kind === "rewrites" ? from : null;
      // Refining keeps the Style those Rewrites came from.
      chooseStyle(refineFrom.current ? (lastRequest.current?.styleId ?? homeStyle.current) : homeStyle.current);
      anchorAtCaret();
      setState({
        kind: "composer",
        refining: refineFrom.current?.rewrites ?? null,
        draft,
        writing: !refineFrom.current && !target.current?.text.trim(),
      });
    },
    [anchorAtCaret, chooseStyle, setState, showMessage],
  );

  const restoreFocus = useCallback(() => {
    const restore = restoreSelection.current;
    restoreSelection.current = null;
    restore?.();
  }, []);

  // ---- Charge -----------------------------------------------------------------
  const fireCharge = useCallback(() => {
    const c = charge.current;
    if (!c) return;
    c.fired = true;
    const s = c.before;
    const req: RewriteRequest =
      s.kind === "rewrites" && lastRequest.current
        ? lastRequest.current // Charging over Rewrites asks again.
        : { targetText: target.current!.text, context: pageContext(), host: pageHost() };
    void startRequest({ ...req });
  }, [startRequest]);

  const startCharge = useCallback(() => {
    const f = field.current;
    if (!f || !prefs.current.rewrites) return false;
    const before = stateRef.current;
    if (before.kind !== "rewrites") {
      const t = f.captureTarget();
      if (!t) return false;
      target.current = t;
      applied.current = null;
      restoreSelection.current = null;
    }
    // The total hold time is unchanged: the fill covers what's left after the settle.
    const ms = prefs.current.chargeMs;
    if (before.kind !== "rewrites" && !target.current?.text.trim()) {
      // Nothing to rewrite: after the settle, go straight to the Composer so the
      // writer can ask for new text. A tap gets there through keyup instead.
      const show = window.setTimeout(() => {
        const c = charge.current;
        if (!c || c.fired) return;
        charge.current = null;
        openComposer(before);
      }, ALT_SETTLE_MS);
      charge.current = { timer: -1, show, started: performance.now(), before, fired: false };
      return true;
    }
    const show = window.setTimeout(() => {
      const c = charge.current;
      if (!c || c.fired) return;
      c.show = undefined;
      anchorAtCaret();
      setState({ kind: "charging", ms: Math.max(ms - ALT_SETTLE_MS, 100) });
    }, ALT_SETTLE_MS);
    charge.current = {
      timer: window.setTimeout(fireCharge, ms),
      show,
      started: performance.now(),
      before,
      fired: false,
    };
    return true;
  }, [anchorAtCaret, fireCharge, openComposer, setState]);

  const cancelCharge = useCallback(() => {
    const c = charge.current;
    if (!c || c.fired) return;
    window.clearTimeout(c.timer);
    charge.current = null;
    if (c.show !== undefined) {
      // Still pending: nothing was shown, so there's nothing to undo.
      window.clearTimeout(c.show);
      return;
    }
    setState(c.before.kind === "rewrites" || c.before.kind === "candidates" ? c.before : { kind: "hidden" });
  }, [setState]);

  // ---- page events --------------------------------------------------------------
  useEffect(() => {
    const ours = (node: EventTarget | null) => node === shadowHost;

    const onFocusIn = (e: FocusEvent) => {
      if (ours(e.target)) return;
      const el = focusedEditable();
      if (el && field.current?.el === el) return;
      if (field.current && stateRef.current.kind !== "hidden") hide();
      field.current = el ? fieldFor(el) : null;
      dismissed.current = null;
    };
    const onFocusOut = () => {
      // Wait for focus to land, then decide whether it left for good.
      setTimeout(() => {
        if (document.activeElement === shadowHost) return;
        const el = focusedEditable();
        if (el && field.current?.el === el) return;
        if (stateRef.current.kind !== "hidden") hide();
        field.current = el ? fieldFor(el) : null;
      }, 0);
    };
    let settleTimer: number | undefined;
    const onInput = (e: Event) => {
      if (!contextAlive()) return;
      if (!field.current || (e as InputEvent).isComposing) return;
      const path = e.composedPath();
      if (!path.includes(field.current.el)) return;
      lastInput.current = { trusted: e.isTrusted, data: (e as InputEvent).data ?? null };
      window.clearTimeout(settleTimer);
      if (stateRef.current.kind === "candidates") void analyze();
      else {
        analyzeSeq.current++; // drop any lookup still in flight for an older prefix
        settleTimer = window.setTimeout(() => void analyze(), SETTLE_MS);
      }
    };
    let typedAt = 0;
    const onSelectionChange = () => {
      // Caret moved by click or arrow keys (not by typing): the Candidates no longer apply.
      if (performance.now() - typedAt < 80) return;
      const s = stateRef.current;
      if (s.kind !== "candidates" && s.kind !== "learn") return;
      // Editors that re-apply the selection on their own (Medium does while
      // autosaving) fire this without the caret moving: keep the Island then.
      const word = field.current?.wordAtCaret();
      const showing = s.kind === "candidates" ? s.word.word : s.word;
      if (word && word.word === showing && (s.kind !== "candidates" || word.start === s.word.start)) return;
      hide();
    };
    // Light dismiss, like any popover: a press anywhere outside the Island
    // closes it, the writer's own field included (focus never leaves it there,
    // and some editors keep focus wherever you click). Candidates in their own
    // field follow the caret instead (selectionchange).
    const onPointerDown = (e: PointerEvent) => {
      if (!e.isTrusted) return;
      const s = stateRef.current;
      if (s.kind === "hidden") return;
      const path = e.composedPath();
      if (path.includes(shadowHost)) return;
      const inField = !!field.current && path.includes(field.current.el);
      if ((s.kind === "candidates" || s.kind === "learn") && inField) return;
      // The press puts the caret where it wants: no going back to Rewrites,
      // no restoring the selection the Composer saved.
      refineFrom.current = null;
      restoreSelection.current = null;
      hide();
    };
    let frame = 0;
    let resized = false;
    const onViewportChange = (e: Event) => {
      if (stateRef.current.kind === "hidden") return;
      if (e.type === "resize") resized = true;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const r = resized;
        resized = false;
        for (const listener of viewportListeners.current) listener(r);
      });
    };

    const onKeyDown = (e: KeyboardEvent) => {
      // Only real key presses: a page must not be able to Charge (and send its
      // field to the writer's AI account) or open the Composer by faking keys.
      if (!e.isTrusted || !contextAlive()) return;
      if (!enabledRef.current || ours(e.target)) return;
      if (e.isComposing) return;
      const s = stateRef.current;
      const { chargeKey } = prefs.current;

      if (altOverRewrites.current !== undefined && !matchesChargeKey(e, chargeKey)) {
        window.clearTimeout(altOverRewrites.current);
        altOverRewrites.current = undefined;
      }

      if (charge.current && !charge.current.fired) {
        if (!matchesChargeKey(e, chargeKey)) cancelCharge();
        else if (e.repeat) e.preventDefault();
        return;
      }

      if (matchesChargeKey(e, chargeKey) && !e.repeat && onlyChargeKeyHeld(e, chargeKey)) {
        if (s.kind === "composer" || s.kind === "generating") return;
        if (s.kind === "rewrites") {
          // Over Rewrites the key opens the Composer to refine them (no new Charge),
          // after 100ms: a combination like Alt+Tab presses its second key first.
          e.preventDefault();
          window.clearTimeout(altOverRewrites.current);
          altOverRewrites.current = window.setTimeout(() => {
            altOverRewrites.current = undefined;
            if (stateRef.current === s) openComposer(s);
          }, ALT_SETTLE_MS);
          return;
        }
        if (!field.current || focusedEditable() !== field.current.el) return;
        if (startCharge()) e.preventDefault();
        return;
      }

      if (!isPrintable(e) && e.key !== "Backspace") {
        typedAt = 0;
        return;
      }
      typedAt = performance.now();
      if (s.kind === "candidates" && s.picking && !/^[1-9 ]$/.test(e.key)) {
        // A letter ends Pick Mode and types as usual.
        setState({ ...s, picking: false, highlight: restingHighlight() });
      } else if (s.kind === "rewrites" && isPrintable(e) && !/^[1-9]$/.test(e.key)) {
        // Typing over Rewrites starts an Instruction that refines them.
        e.preventDefault();
        e.stopPropagation();
        openComposer(s, e.key);
      } else if (s.kind === "rewrites" && /^[1-9]$/.test(e.key)) {
        // Digits apply a Rewrite (handled by the Rewrites scope).
      } else if (s.kind === "rewrites" || s.kind === "message" || s.kind === "connect") {
        hide();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!e.isTrusted) return;
      if (altOverRewrites.current !== undefined && matchesChargeKey(e, prefs.current.chargeKey)) {
        // A clean tap: no other key came, open it now.
        window.clearTimeout(altOverRewrites.current);
        altOverRewrites.current = undefined;
        const s = stateRef.current;
        if (s.kind === "rewrites") openComposer(s);
        return;
      }
      const c = charge.current;
      if (!c || c.fired || !matchesChargeKey(e, prefs.current.chargeKey)) return;
      // Released early: open the Composer instead of sending.
      e.preventDefault();
      window.clearTimeout(c.timer);
      window.clearTimeout(c.show);
      charge.current = null;
      openComposer(c.before);
    };
    const onBlur = () => {
      cancelCharge();
      window.clearTimeout(altOverRewrites.current);
      altOverRewrites.current = undefined;
    };

    document.addEventListener("focusin", onFocusIn, true);
    document.addEventListener("focusout", onFocusOut, true);
    document.addEventListener("input", onInput, true);
    document.addEventListener("selectionchange", onSelectionChange);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("scroll", onViewportChange, { capture: true, passive: true });
    window.addEventListener("resize", onViewportChange, { passive: true });
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    // The page may already have focus in a field when we mount lazily.
    const el = focusedEditable();
    if (el) field.current = fieldFor(el);
    return () => {
      document.removeEventListener("focusin", onFocusIn, true);
      document.removeEventListener("focusout", onFocusOut, true);
      document.removeEventListener("input", onInput, true);
      document.removeEventListener("selectionchange", onSelectionChange);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("scroll", onViewportChange, true);
      window.removeEventListener("resize", onViewportChange);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
      cancelAnimationFrame(frame);
      window.clearTimeout(settleTimer);
    };
  }, [analyze, cancelCharge, hide, openComposer, restingHighlight, setState, shadowHost, startCharge]);

  // ---- actions -----------------------------------------------------------------
  const accept = useCallback(
    (index: number, suffix = "") => {
      const s = stateRef.current;
      if (s.kind !== "candidates") return;
      const c = s.candidates[index];
      if (!c || !field.current) return;
      field.current.replaceWord(s.word, c.word + suffix);
      hide();
    },
    [hide],
  );

  const controller: IslandController = {
    state,
    anchor: () => anchorFn.current(),
    anchorTick,
    onViewportChange,
    enabled,
    chargeKey,
    highlightChanges,
    learnable,
    noKeys: !!options.noKeys,
    preferAbove,
    history,
    styles,
    styleId,
    cycleStyle(delta) {
      if (styles.length < 2) return;
      const at = Math.max(
        0,
        styles.findIndex((st) => st.id === styleIdRef.current),
      );
      chooseStyle(styles[(at + delta + styles.length) % styles.length].id);
    },
    setStyle(id) {
      if (styles.some((st) => st.id === id)) chooseStyle(id);
    },
    styleMenu(close) {
      styleMenuClose.current = close;
    },
    next() {
      const s = stateRef.current;
      if (s.kind !== "candidates") return;
      // With the first already picked, Tab moves on to the second.
      const from = s.picking || s.highlight >= 0 ? s.highlight : -1;
      const highlight = (from + 1) % s.candidates.length;
      setState({ ...s, picking: true, highlight });
    },
    previous() {
      const s = stateRef.current;
      if (s.kind !== "candidates") return;
      const n = s.candidates.length;
      const highlight = s.picking || s.highlight > 0 ? (s.highlight - 1 + n) % n : n - 1;
      setState({ ...s, picking: true, highlight });
    },
    pick: accept,
    acceptHighlighted(suffix) {
      const s = stateRef.current;
      if (s.kind === "candidates" && s.highlight >= 0) accept(s.highlight, suffix);
    },
    leavePickMode() {
      const s = stateRef.current;
      if (s.kind === "candidates") setState({ ...s, picking: false, highlight: restingHighlight() });
    },
    dismiss() {
      const s = stateRef.current;
      const f = field.current;
      if (s.kind === "candidates") {
        dismissed.current = { word: s.word.word, start: s.word.start, at: performance.now() };
        hide();
        setLearnable(true);
        window.clearTimeout(learnTimer.current);
        learnTimer.current = window.setTimeout(() => setLearnable(false), LEARN_WINDOW_MS);
        return;
      }
      if (s.kind === "hidden") {
        // Second Esc on the same word: offer to learn it.
        setLearnable(false);
        const d = dismissed.current;
        const word = f?.wordAtCaret();
        if (d && word && word.start === d.start && word.word === d.word && performance.now() - d.at < LEARN_WINDOW_MS) {
          dismissed.current = { ...d, at: 0 };
          anchorFn.current = () => f!.wordRect(word);
          reanchor(f);
          setState({ kind: "learn", word: word.word, learned: false });
        }
        return;
      }
      if (s.kind === "composer") {
        controller.cancelComposer();
        return;
      }
      hide();
    },
    learn() {
      const s = stateRef.current;
      if (s.kind !== "learn" || s.learned) return;
      void request("words:learn", { word: s.word }).then(() => {
        // The writer may have moved on while it saved: don't bring the Island back.
        const now = stateRef.current;
        if (now.kind !== "learn" || now.word !== s.word) return;
        setState({ kind: "learn", word: s.word, learned: true });
        window.setTimeout(() => {
          if (stateRef.current.kind === "learn") hide();
        }, 900);
      });
    },
    submitInstruction(instruction) {
      const s = stateRef.current;
      if (s.kind !== "composer" || !target.current) return;
      const trimmed = instruction.trim();
      // An empty box with no Instruction: nothing to ask for yet.
      if (!trimmed && !target.current.text.trim() && !s.refining) return;
      if (trimmed) {
        const next = [trimmed, ...history.filter((h) => h !== trimmed)].slice(0, settings.MAX_INSTRUCTION_HISTORY);
        setHistory(next);
        void settings.instructionHistory.setValue(next);
      }
      if (trimmed) tipSignal({ kind: "instruction", text: trimmed });
      restoreFocus();
      void startRequest({
        targetText: target.current.text,
        instruction: trimmed || undefined,
        previous: s.refining ?? undefined,
        context: pageContext(),
        styleId: styleIdRef.current,
        host: pageHost(),
      });
    },
    cancelComposer() {
      // Esc comes here (the Island's Esc listener runs first and keeps the key
      // to itself): with the Style menu open, it closes just the menu.
      const closeMenu = styleMenuClose.current;
      if (closeMenu) {
        styleMenuClose.current = null;
        closeMenu();
        return;
      }
      const back = refineFrom.current;
      refineFrom.current = null;
      if (back) {
        // Esc in a Composer opened over Rewrites returns to that list.
        setState(back);
        restoreFocus();
        return;
      }
      hide();
      restoreFocus();
    },
    backToRewrites() {
      controller.cancelComposer();
    },
    refine() {
      const s = stateRef.current;
      if (s.kind === "rewrites") openComposer(s);
    },
    moveRewrite(delta) {
      const s = stateRef.current;
      if (s.kind !== "rewrites") return;
      const n = s.rewrites.length;
      setState({ ...s, highlight: (s.highlight + delta + n) % n });
    },
    async applyRewrite(index, chosen, linger = 0) {
      const s = stateRef.current;
      if (s.kind !== "rewrites") return false;
      const rewrite = s.rewrites[index];
      if (!rewrite || !field.current || !target.current) return false;
      const mode = chosen ?? prefs.current.writingMode;
      // Enter, a number or a click on the Rewrite itself always closes the
      // list. "Close the rewrites after" is for the row's Replace, Insert and
      // Copy buttons, the ones that pass a mode.
      const stay = chosen !== undefined && !prefs.current.closeAfter.includes(mode);
      // A Rewrite used is the moment a Tip about Styles might help.
      const used = () => (tipSignal({ kind: "rewrite-applied" }), true);
      // Close after the button's check has had its moment, unless something
      // else (typing, a new Charge) took the Island over in between.
      const close = () => {
        if (!linger) return hide();
        const shown = stateRef.current;
        window.setTimeout(() => stateRef.current === shown && hide(), linger);
      };
      // Left open, the list marks what was applied; `stateRef` may have moved
      // on while the clipboard was busy, so only mark the list it came from.
      const mark = () => {
        const now = stateRef.current;
        if (now.kind === "rewrites" && now.rewrites === s.rewrites)
          setState({ ...now, applied: index, highlight: index });
      };
      if (mode === "copy") {
        try {
          await navigator.clipboard.writeText(rewrite);
        } catch {
          target.current = null;
          showMessage("The page blocked copying. Try Replace or Insert.", "error");
          return false;
        }
        if (stay) return (mark(), used());
        target.current = null;
        // The keys have no check to show, so they say it in words.
        if (linger) close();
        else showMessage("Copied to the clipboard", "info");
        return used();
      }
      const f = field.current;
      // Writing moves the caret the Island points at; pinned to the Field, the
      // list stays put (and on screen) for the next pick.
      if (stay) pinAnchorToField(f);
      let at: TargetText | null;
      if (applied.current && f.targetIntact(applied.current)) {
        // A Rewrite applied a moment ago is still there as written: swap this one in.
        at = f.replaceTarget(applied.current, rewrite);
      } else if (mode === "replace" && !f.targetIntact(target.current)) {
        // The writer typed while it was writing: replacing would lose that, so
        // add the Rewrite at the caret instead and say so.
        f.insertAtCaret(f.captureTarget() ?? target.current, rewrite);
        target.current = null;
        applied.current = null;
        showMessage("Your text changed, so the Rewrite went at the caret.", "info");
        return false;
      } else {
        at = mode === "insert" ? f.insertAtCaret(target.current, rewrite) : f.replaceTarget(target.current, rewrite);
      }
      // Staying open needs to know where the text went; when the editor can't
      // say, close as if the setting were on.
      if (stay && at) {
        applied.current = at;
        mark();
        return used();
      }
      target.current = null;
      applied.current = null;
      close();
      return used();
    },
    openSettings() {
      void request("options:open", null);
      hide();
    },
    openStyles() {
      void request("options:open", { path: "/styles" });
      hide();
    },
  };
  return controller;
}
