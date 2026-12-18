import { ALT_SETTLE_MS } from "@/components/island/session/charge";
import { TOO_LONG } from "@/components/island/session/text";
import type { IslandState } from "@/components/island/state";
import { host } from "@/lib/host";
import { MAX_TARGET_CHARS, request, type RewriteEvent, type RewriteRequest } from "@/lib/messages";
import * as settings from "@/lib/storage";
import {
  captureTarget,
  composeCancel,
  composeStart,
  releaseIsland,
  type ChargeEvent,
  type IslandKey,
  type NativeField,
  type NativeTarget,
} from "~/native";
import { NO_KEYBOARD, takeKeyboard } from "./composer-keys";
import { createKept } from "./kept";
import { homeStyle } from "./prefs";
import { rewriteKey } from "./rewrite-keys";
import type { Charge, RewritesHost } from "./rewrites-host";
import { writeBack } from "./write-back";

const say = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Charges, the Composer and Rewrites on desktop, as the extension has them:
 * hold the Charge key to rewrite the selection (or the whole box), tap it to
 * open the Composer, then pick a Rewrite with the keys. The Composer is the
 * one time the Island takes the keyboard from the app.
 */
export function createRewrites(h: RewritesHost) {
  const { store } = h;
  const state = () => store.get().state;
  const set = (next: IslandState) => store.set({ state: next });
  let charge: Charge | null = null;
  /** What the Rewrites replace, and the app and field they came from. */
  let target: NativeTarget | null = null;
  let source: NativeField | null = null;
  let lastRequest: RewriteRequest | null = null;
  let refineFrom: Extract<IslandState, { kind: "rewrites" }> | null = null;
  let stopStream: (() => void) | null = null;
  let styleMenuClose: (() => void) | null = null;
  /** The Island has the keyboard (the Composer is open). */
  let composing = false;
  /** Each Composer's number, so a blur from closing one can't close the next. */
  let composerRun = 0;
  /** The Charge key went down over Rewrites: the Composer opens to refine them, unless another key follows. */
  let refineTimer: ReturnType<typeof setTimeout> | undefined;
  /** A Rewrite the writer left for another app. */
  const kept = createKept(store, h.message);

  const stop = () => {
    const s = stopStream;
    stopStream = null;
    s?.();
  };

  /** A Charge came to something: `t` in `f` is what's rewritten now, and a kept Rewrite is let go. */
  function take(t: NativeTarget, f: NativeField) {
    stop();
    kept.drop();
    target = t;
    source = f;
  }

  /** Hand the keyboard back to the app (`back`), or leave it where the writer took it. */
  function leaveComposer(back: boolean) {
    styleMenuClose = null;
    if (!composing) return;
    composing = false;
    void releaseIsland(back).catch(() => {});
  }

  function requestFor(t: NativeTarget, extra: Partial<RewriteRequest> = {}): RewriteRequest {
    const f = source;
    return {
      targetText: t.text,
      context: f ? `${f.title || f.appName} (${f.appName})` : undefined,
      host: f?.app,
      ...extra,
    };
  }

  async function start(req: RewriteRequest) {
    stop();
    kept.drop();
    const fail = (text: string) => kept.show({ kind: "message", text, tone: "error" });
    if (req.targetText.length > MAX_TARGET_CHARS) {
      h.anchorAtCaret();
      return h.message(TOO_LONG(), "error");
    }
    lastRequest = req;
    h.anchorAtCaret();
    set({ kind: "generating", rewrites: [], original: req.targetText });
    let status;
    try {
      status = await request("ai:status", null);
    } catch (error) {
      return fail(say(error));
    }
    if (lastRequest !== req || kept.state().kind !== "generating") return;
    if (!status.ready) return kept.show({ kind: "connect", reason: status.reason });
    let ended = false;
    const mine = () => !ended && lastRequest === req;
    const onEvent = (event: RewriteEvent) => {
      if (!mine()) return;
      if (event.type === "partial")
        return kept.show({ kind: "generating", rewrites: event.rewrites, original: req.targetText });
      ended = true;
      stopStream = null;
      if (event.type === "done") {
        if (!event.rewrites.length) fail("The model returned nothing. Charge again.");
        else kept.show({ kind: "rewrites", rewrites: event.rewrites, original: req.targetText, highlight: 0 });
      } else if (event.code === "not-configured" || event.code === "auth") {
        kept.show({ kind: "connect", reason: event.message });
      } else if (event.code !== "stopped") {
        fail(event.message);
      }
    };
    try {
      const hostStop = host().rewrite(req, onEvent);
      stopStream = () => {
        ended = true;
        hostStop();
      };
      if (ended) stopStream = null;
    } catch (error) {
      fail(say(error));
    }
  }

  /** Open the Composer: over Rewrites (`from`) it refines them; `draft` starts its Instruction. */
  function openComposer(from: IslandState, t: NativeTarget, draft = "") {
    if (from.kind !== "rewrites" && t.text.length > MAX_TARGET_CHARS) {
      void composeCancel().catch(() => {});
      h.anchorAtCaret();
      return h.message(TOO_LONG(), "error");
    }
    // Over Rewrites after the Charge key's hold: keys typed from here wait for the Composer.
    void composeStart().catch(() => {});
    refineFrom = from.kind === "rewrites" ? from : null;
    store.set({
      styleId: refineFrom ? (lastRequest?.styleId ?? homeStyle(store, source?.app)) : homeStyle(store, source?.app),
    });
    h.anchorAtCaret();
    set({
      kind: "composer",
      refining: refineFrom?.rewrites ?? null,
      draft,
      writing: !refineFrom && !t.text.trim(),
    });
    composing = true;
    const run = ++composerRun;
    const typed = (text: string) => {
      const now = state();
      if (run === composerRun && now.kind === "composer") set({ ...now, draft: now.draft + text });
    };
    void takeKeyboard(typed).then((ok) => ok || ((composing = false), h.message(NO_KEYBOARD, "error")));
  }

  function chargeDown() {
    const { prefs } = store.get();
    const f = h.field();
    if (!prefs.rewrites || !f || prefs.offIn.includes(f.app) || composing || charge) return;
    const before = state();
    // As in the extension: no Charge while a Rewrite is on its way or the Composer is open.
    if (before.kind === "generating" || before.kind === "composer" || before.kind === "charging") return;
    if (before.kind === "rewrites") {
      // Over Rewrites the key opens the Composer to refine them, after a moment:
      // a combination like Alt+Tab presses its second key first.
      clearTimeout(refineTimer);
      refineTimer = setTimeout(() => {
        refineTimer = undefined;
        if (state() === before && target) openComposer(before, target);
      }, ALT_SETTLE_MS);
      return;
    }
    const c: Charge = {
      before,
      field: f,
      target: captureTarget(MAX_TARGET_CHARS).catch((error: unknown) => {
        console.warn("Pebble: nothing to Charge:", error);
        return null;
      }),
      fired: false,
      shown: false,
      // The total hold is unchanged: the fill covers what's left after the settle.
      show: setTimeout(() => {
        void c.target.then((t) => {
          if (charge !== c || c.fired) return;
          if (!t) return void (charge = null);
          if (!t.text.trim()) {
            // Nothing to rewrite: straight to the Composer, to ask for new text.
            clearTimeout(c.timer);
            charge = null;
            take(t, f);
            return openComposer(before, t);
          }
          c.shown = true;
          h.anchorAtCaret();
          set({ kind: "charging", ms: Math.max(prefs.chargeMs - ALT_SETTLE_MS, 100) });
        });
      }, ALT_SETTLE_MS),
      timer: setTimeout(() => {
        c.fired = true;
        void c.target.then((t) => {
          if (charge !== c) return;
          charge = null;
          if (!t) return h.hide();
          take(t, f);
          void start(requestFor(t, { styleId: homeStyle(store, source?.app) }));
        });
      }, prefs.chargeMs),
    };
    charge = c;
  }

  /** The Charge key came up before the Charge fired: the Composer instead. */
  function chargeUp() {
    const c = charge;
    if (!c || c.fired) return;
    clearTimeout(c.timer);
    clearTimeout(c.show);
    // A tap opens the Composer once the target is read: keys typed meanwhile wait for it.
    void composeStart().catch(() => {});
    void c.target.then((t) => {
      if (charge !== c) return void composeCancel().catch(() => {});
      charge = null;
      if (!t) {
        void composeCancel().catch(() => {});
        return c.shown ? h.hide() : undefined;
      }
      take(t, c.field);
      openComposer(c.before, t);
    });
  }

  function chargeCancel() {
    clearTimeout(refineTimer);
    refineTimer = undefined;
    const c = charge;
    if (!c || c.fired) return;
    clearTimeout(c.timer);
    clearTimeout(c.show);
    charge = null;
    if (!c.shown) return;
    set(c.before.kind === "candidates" ? c.before : { kind: "hidden" });
  }

  function onCharge(event: ChargeEvent) {
    if (event === "down") chargeDown();
    else if (event === "up") chargeUp();
    else chargeCancel();
  }

  /** Write Rewrite `index` the way `mode` says (default: the Writing setting), then close. */
  async function apply(index: number, mode?: settings.WritingMode): Promise<boolean> {
    const st = state();
    if (st.kind !== "rewrites" || !target) return false;
    const rewrite = st.rewrites[index];
    if (rewrite === undefined) return false;
    const how = mode ?? store.get().prefs.writingMode;
    const t = target;
    h.hide();
    try {
      const note = await writeBack(t, rewrite, how);
      if (note) h.message(note, "info");
      target = null;
      return true;
    } catch (error) {
      h.message(say(error), "error");
      return false;
    }
  }

  function move(delta: number) {
    const st = state();
    if (st.kind !== "rewrites") return;
    const n = st.rewrites.length;
    set({ ...st, highlight: (st.highlight + delta + n) % n });
  }

  /** Act on a key the hook kept; false when it means nothing now. */
  const use = (key: IslandKey) =>
    rewriteKey(state(), key, {
      hide: h.hide,
      openSettings: () => openSettings(),
      move,
      apply: (i) => void apply(i),
      refine,
    });

  function refine(draft = "") {
    const st = state();
    if (st.kind !== "rewrites" || !target) return false;
    openComposer(st, target, draft);
    return true;
  }

  function submitInstruction(instruction: string) {
    const st = state();
    if (st.kind !== "composer" || !target) return;
    const trimmed = instruction.trim();
    if (!trimmed && !target.text.trim() && !st.refining) return;
    if (trimmed) {
      const { history } = store.get();
      const next = [trimmed, ...history.filter((x) => x !== trimmed)].slice(0, settings.MAX_INSTRUCTION_HISTORY);
      store.set({ history: next });
      void settings.instructionHistory.setValue(next);
    }
    leaveComposer(true);
    void start(
      requestFor(target, {
        instruction: trimmed || undefined,
        previous: st.refining ?? undefined,
        styleId: store.get().styleId,
      }),
    );
  }

  function cancelComposer() {
    const close = styleMenuClose;
    if (close) {
      styleMenuClose = null;
      return close();
    }
    const back = refineFrom;
    refineFrom = null;
    if (back) set(back);
    else h.hide();
    leaveComposer(true);
  }

  function openSettings(path?: string) {
    h.hide();
    leaveComposer(true);
    void request("options:open", path ? { path } : null).catch(() => {});
  }

  return {
    onCharge,
    use,
    apply,
    move,
    submitInstruction,
    cancelComposer,
    openSettings,
    refine,
    /** A click beside the Island: the Composer closes, and the Rewrites it was refining go too. */
    closeComposer() {
      refineFrom = null;
      h.hide();
      leaveComposer(true);
    },
    styleMenu(close: (() => void) | null) {
      styleMenuClose = close;
    },
    /** Which Composer is open, for `blurred`. */
    composerRun: () => composerRun,
    /** Differs from the extension (Windows moves focus away): another window took focus while Composer `run` was open. */
    blurred(run: number) {
      if (!composing || run !== composerRun) return;
      leaveComposer(false);
      if (state().kind === "composer") h.hide();
    },
    /** The writer went elsewhere: what the Island shows goes on off it. */
    leave: kept.keep,
    /** Whether a Rewrite waits for the writer to come back. */
    left: kept.any,
    /** They're back in its app, and the Island is hidden: it shows again, as it stands now. */
    back() {
      h.anchorAtCaret();
      kept.restore();
    },
    /** The Island hid: no stream keeps writing into it (a kept Rewrite's goes on), no Charge brings it back, and the app has the keyboard. */
    reset() {
      if (!kept.any()) stop();
      clearTimeout(refineTimer);
      refineTimer = undefined;
      if (charge) {
        clearTimeout(charge.timer);
        clearTimeout(charge.show);
        charge = null;
      }
      leaveComposer(true);
    },
    /** While these are up, the field's changes don't bring Candidates. */
    busy: () => composing || charge !== null || ["charging", "composer", "generating"].includes(state().kind),
    /** The field the Rewrites on show came from, to tell when the writer moved on. */
    source: () => source,
  };
}

export type Rewrites = ReturnType<typeof createRewrites>;
