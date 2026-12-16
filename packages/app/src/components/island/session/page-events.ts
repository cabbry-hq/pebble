import { listenKeys } from "@/lib/early-keys";
import { contextAlive } from "@/lib/extension-context";
import { drawnField, onDrawnChange } from "@/lib/field/drawn";
import { fieldFor, focusedEditable, type Field } from "@/lib/field/field";
import { listenFocusIn } from "@/lib/field/focus-in";
import { pollFocus } from "@/lib/field/focus-poll";
import { analyze } from "./analyze";
import { ALT_SETTLE_MS, cancelCharge, releaseCharge, startCharge } from "./charge";
import { placeHost } from "./host";
import { openComposer } from "./requests";
import { mayShowIn, stillSeen } from "./seen";
import { forgetLearnable, hide, islandState, restingHighlight, setState, type IslandSession } from "./session";
import { isPrintable, matchesChargeKey, onlyChargeKeyHeld } from "./text";

/** Follow the page: focus, typing, the caret, presses outside, scrolling and the Charge key. Returns a stop. */
export function listenToPage(s: IslandSession): () => void {
  const ours = (node: EventTarget | null) => node === s.shadowHost;

  /**
   * A Field that draws its own text (Google Docs) may type through a frame of
   * its own, where the page's key events never come: its keys are listened
   * for in that frame's window while the Field is the one written in.
   */
  let keys: Window | null = null;
  let stopFrameKeys = () => {};
  const setField = (field: Field | null) => {
    s.field = field;
    const next = (field && drawnField(field.el)?.keys) || null;
    if (next === keys) return;
    stopFrameKeys();
    keys?.removeEventListener("blur", onBlur);
    keys = next;
    stopFrameKeys = keys ? listenKeys(keys, onKeyDown, onKeyUp) : () => {};
    keys?.addEventListener("blur", onBlur);
  };
  const onFocusIn = (e?: FocusEvent) => {
    // Focus moving inside the Island (heard in its own shadow root, or retargeted to it).
    if (e?.composedPath().includes(s.shadowHost)) return;
    const el = focusedEditable();
    // The same Field (help for a Mark may have set it while focus was elsewhere): its keys are listened for from now.
    if (el && s.field?.el === el) return setField(s.field);
    if (s.field && islandState(s).kind !== "hidden") hide(s);
    setField(el ? fieldFor(el) : null);
    s.dismissed = null;
    forgetLearnable(s);
    placeHost(s);
  };
  const onFocusOut = () => {
    // Wait for focus to land, then decide whether it left for good.
    setTimeout(() => {
      if (document.activeElement === s.shadowHost) return;
      const el = focusedEditable();
      if (el && s.field?.el === el) return;
      if (islandState(s).kind !== "hidden") hide(s);
      setField(el ? fieldFor(el) : null);
      placeHost(s);
    }, 0);
  };
  let settleTimer: number | undefined;
  const onInput = (e: Event) => {
    if (!s.field || (e as InputEvent).isComposing) return;
    if (!e.composedPath().includes(s.field.el)) return;
    // Edits no printable key made (paste, Delete, a line break, undo) end
    // Rewrites and notes as typing does. The Island's own writes are always
    // `insertText` (execCommand), so they never close what they just opened.
    const kind = islandState(s).kind;
    const type = (e as InputEvent).inputType;
    if (e.isTrusted && type && !type.startsWith("insertText") && type !== "insertCompositionText") {
      if (kind === "rewrites" || kind === "message" || kind === "connect") hide(s);
    }
    typed({ trusted: e.isTrusted, data: (e as InputEvent).data ?? null });
  };
  /** The Field's text changed under the writer's hands. */
  const typed = (input: IslandSession["lastInput"]) => {
    if (!contextAlive()) return;
    s.lastInput = input;
    forgetLearnable(s);
    window.clearTimeout(settleTimer);
    // Typing ends help for a Mark: the word at the caret takes over, after the usual pause.
    const before = islandState(s);
    if (before.kind === "candidates" && before.mark) hide(s);
    if (islandState(s).kind === "candidates") void analyze(s);
    else {
      s.analyzeSeq++; // drop any lookup still in flight for an older prefix
      // Candidates first appear once typing pauses (the writer's `suggestDelayMs`); showing, they follow every key.
      settleTimer = window.setTimeout(() => void analyze(s), s.suggestDelay);
    }
  };
  let typedAt = 0;
  const onSelectionChange = () => {
    // Caret moved by click or arrow keys (not by typing): the Candidates no longer apply.
    if (performance.now() - typedAt < 80) return;
    const st = islandState(s);
    if (st.kind !== "candidates" && st.kind !== "learn") return;
    // Help for a Mark follows the Mark (the Marks controller closes it).
    if (st.kind === "candidates" && st.mark) return;
    // Editors that re-apply the selection on their own (Medium does while
    // autosaving) fire this without the caret moving: keep the Island then.
    const word = s.field?.wordAtCaret();
    const showing = st.kind === "candidates" ? st.word.word : st.word;
    if (word && word.word === showing && (st.kind !== "candidates" || word.start === st.word.start)) return;
    hide(s);
  };
  const stopDrawn = onDrawnChange((field, change) => {
    // Into the Field, or out of it: whichever it was, where focus is now says.
    if (change === "focus") return focusedEditable() === field.el ? onFocusIn() : onFocusOut();
    if (field !== s.field) return;
    // What the writer typed isn't known, only that they did.
    if (change === "typed") typed({ trusted: true, data: null });
    else if (change === "caret") onSelectionChange();
  });
  // Light dismiss, like any popover: a press anywhere outside the Island
  // closes it, the writer's own field included (focus never leaves it there,
  // and some editors keep focus wherever you click). Candidates in their own
  // field follow the caret instead (selectionchange).
  const onPointerDown = (e: PointerEvent) => {
    if (!e.isTrusted) return;
    const st = islandState(s);
    if (st.kind === "hidden") return;
    const path = e.composedPath();
    if (path.includes(s.shadowHost)) return;
    const inField = !!s.field && path.includes(s.field.el);
    if ((st.kind === "candidates" || st.kind === "learn") && inField) return;
    // The press puts the caret where it wants: no going back to Rewrites,
    // no restoring the selection the Composer saved.
    s.refineFrom = null;
    s.restoreSelection = null;
    hide(s);
  };
  let frame = 0;
  let resized = false;
  const onViewportChange = (e: Event) => {
    if (islandState(s).kind === "hidden") return;
    if (e.type === "resize") resized = true;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const r = resized;
      resized = false;
      for (const listener of s.viewportListeners) listener(r);
    });
  };

  /**
   * The Charge key alone, pressed where Pebble Charges: its down, repeats and
   * up are Pebble's, and the page's own listeners never hear them (Outlook
   * opens its key tips on a lone Alt). A site whose keys are its own (Sheets)
   * still hears them. A second key ends the hold, and the page hears the rest.
   */
  let held = false;
  const claim = (e: KeyboardEvent) => {
    e.preventDefault();
    if (!s.noKeys) e.stopImmediatePropagation();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // Only real key presses: a page must not be able to Charge (and send its
    // field to the writer's AI account) or open the Composer by faking keys.
    if (!e.isTrusted || !contextAlive()) return;
    const { enabled, prefs } = s.store.getState();
    const { chargeKey } = prefs;
    if (held) {
      if (matchesChargeKey(e, chargeKey)) claim(e);
      else held = false;
    }
    if (!enabled || ours(e.target)) return;
    if (e.isComposing) return;
    // The Island's keys are only for an Island the writer can see.
    if (!stillSeen(s)) return;
    const st = islandState(s);

    if (s.altOverRewrites !== undefined && !matchesChargeKey(e, chargeKey)) {
      window.clearTimeout(s.altOverRewrites);
      s.altOverRewrites = undefined;
    }

    if (s.charge && !s.charge.fired) {
      if (!matchesChargeKey(e, chargeKey)) cancelCharge(s);
      return;
    }

    if (matchesChargeKey(e, chargeKey) && !e.repeat && onlyChargeKeyHeld(e, chargeKey)) {
      if (st.kind === "composer" || st.kind === "generating") return;
      // Where the page wouldn't show the Island, the key is the page's.
      if (s.field && !mayShowIn(s, s.field.el)) return;
      if (st.kind === "rewrites") {
        // Over Rewrites the key opens the Composer to refine them (no new Charge),
        // after 100ms: a combination like Alt+Tab presses its second key first.
        held = true;
        claim(e);
        window.clearTimeout(s.altOverRewrites);
        s.altOverRewrites = window.setTimeout(() => {
          s.altOverRewrites = undefined;
          if (islandState(s) === st) openComposer(s, st);
        }, ALT_SETTLE_MS);
        return;
      }
      if (!s.field || focusedEditable() !== s.field.el) return;
      if (startCharge(s)) {
        held = true;
        claim(e);
      }
      return;
    }

    if (!isPrintable(e) && e.key !== "Backspace") {
      typedAt = 0;
      return;
    }
    typedAt = performance.now();
    if (st.kind === "candidates" && st.picking && !/^[1-9 ]$/.test(e.key)) {
      // A letter ends Pick Mode and types as usual.
      setState(s, { ...st, picking: false, highlight: restingHighlight(s) });
    } else if (st.kind === "rewrites" && isPrintable(e) && !/^[1-9]$/.test(e.key)) {
      // Typing over Rewrites starts an Instruction that refines them.
      e.preventDefault();
      e.stopPropagation();
      openComposer(s, st, e.key);
    } else if (st.kind === "rewrites" && /^[1-9]$/.test(e.key)) {
      // Digits apply a Rewrite (handled by the Rewrites scope).
    } else if (st.kind === "rewrites" || st.kind === "message" || st.kind === "connect") {
      hide(s);
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    if (!e.isTrusted) return;
    const { chargeKey } = s.store.getState().prefs;
    if (!matchesChargeKey(e, chargeKey)) return;
    if (held) {
      held = false;
      claim(e);
    }
    if (s.altOverRewrites !== undefined) {
      // A clean tap: no other key came, open it now.
      window.clearTimeout(s.altOverRewrites);
      s.altOverRewrites = undefined;
      const st = islandState(s);
      if (st.kind === "rewrites") openComposer(s, st);
      return;
    }
    // Released early: open the Composer instead of sending.
    releaseCharge(s);
  };
  const onBlur = () => {
    held = false;
    cancelCharge(s);
    window.clearTimeout(s.altOverRewrites);
    s.altOverRewrites = undefined;
  };

  // Focus moving between boxes in one shadow root too, which the document never hears.
  const stopFocusIn = listenFocusIn(onFocusIn);
  document.addEventListener("focusout", onFocusOut, true);
  document.addEventListener("input", onInput, true);
  document.addEventListener("selectionchange", onSelectionChange);
  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("scroll", onViewportChange, { capture: true, passive: true });
  window.addEventListener("resize", onViewportChange, { passive: true });
  const stopKeys = listenKeys(window, onKeyDown, onKeyUp);
  window.addEventListener("blur", onBlur);
  // The page may already have focus in a field when we mount lazily.
  const el = focusedEditable();
  if (el) setField(fieldFor(el));
  placeHost(s);
  const stopPoll = pollFocus(
    () => !!s.field,
    () => onFocusIn(),
  );
  return () => {
    stopPoll();
    setField(null);
    stopDrawn();
    stopFocusIn();
    document.removeEventListener("focusout", onFocusOut, true);
    document.removeEventListener("input", onInput, true);
    document.removeEventListener("selectionchange", onSelectionChange);
    window.removeEventListener("pointerdown", onPointerDown, true);
    window.removeEventListener("scroll", onViewportChange, true);
    window.removeEventListener("resize", onViewportChange);
    stopKeys();
    window.removeEventListener("blur", onBlur);
    cancelAnimationFrame(frame);
    window.clearTimeout(settleTimer);
  };
}
