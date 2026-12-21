import { ALT_SETTLE_MS } from "@/components/island/session/charge";
import { TOO_LONG } from "@/components/island/session/text";
import type { IslandState } from "@/components/island/state";
import { blank } from "@/lib/field/edit";
import { MAX_TARGET_CHARS, request, type RewriteRequest } from "@/lib/messages";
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
import { createStream, say } from "./rewrite-stream";
import type { Charge, RewritesHost } from "./rewrites-host";
import { writeBack } from "./write-back";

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
  let refineFrom: Extract<IslandState, { kind: "rewrites" }> | null = null;
  let styleMenuClose: (() => void) | null = null;
  /** The Island has the keyboard (the Composer is open). */
  let composing = false;
  /** Each Composer's number, so a blur from closing one can't close the next. */
  let composerRun = 0;
  /** The Charge key went down over Rewrites: the Composer opens to refine them, unless another key follows. */
  let refineTimer: ReturnType<typeof setTimeout> | undefined;
  /** A Rewrite the writer left for another app. */
  const kept = createKept(store, h.message);
  const { start, stop, lastRequest } = createStream(h, kept);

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
      styleId: refineFrom ? (lastRequest()?.styleId ?? homeStyle(store, source?.app)) : homeStyle(store, source?.app),
    });
    h.anchorAtCaret();
    set({
      kind: "composer",
      refining: refineFrom?.rewrites ?? null,
      draft,
      writing: !refineFrom && blank(t.text),
    });
    composing = true;
    const run = ++composerRun;
    // Until this Composer closes, or a newer one opens: a late failure then is no one's to show.
    const live = () => run === composerRun && composing;
    const typed = (text: string) => {
      const now = state();
      if (live() && now.kind === "composer") set({ ...now, draft: now.draft + text });
    };
    void takeKeyboard(typed, live).then((ok) => {
      if (ok || !live()) return;
      composing = false;
      h.message(NO_KEYBOARD, "error");
    });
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
      tapped: false,
      shown: false,
      // The total hold is unchanged: the fill covers what's left after the settle.
      show: setTimeout(() => {
        void c.target.then((t) => {
          // A tap since the settle: its own wait on the read opens the Composer, or lets the keys go.
          if (charge !== c || c.fired || c.tapped) return;
          if (!t) return void (charge = null);
          if (blank(t.text)) {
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
    c.tapped = true;
    void composeStart().catch(() => {});
    void c.target.then((t) => {
      // Cancelled meanwhile, which let its keys go: the capture now may be a newer tap's.
      if (charge !== c) return;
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
    if (c.tapped) void composeCancel().catch(() => {});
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
    // Done with now: a Composer opened while it writes has a target of its own.
    target = null;
    h.hide();
    try {
      const note = await writeBack(t, rewrite, how);
      if (note && idle()) h.message(note, "info");
      return true;
    } catch (error) {
      if (idle()) h.message(say(error), "error");
      return false;
    }
  }

  function move(delta: number) {
    const st = state();
    if (st.kind !== "rewrites") return;
    const n = st.rewrites.length;
    set({ ...st, highlight: (st.highlight + delta + n) % n });
  }

  /** While these are up, the field's changes don't bring Candidates. */
  const busy = () => composing || charge !== null || ["charging", "composer", "generating"].includes(state().kind);
  /** Nothing newer of the Rewrites is up or on its way, so a late note doesn't cover it. */
  const idle = () => !busy() && !["rewrites", "connect"].includes(state().kind);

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
    if (!trimmed && blank(target.text) && !st.refining) return;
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
    // The keyboard goes back first: the Rewrites' own keys are asked for once the capture has ended, not dropped by it.
    leaveComposer(true);
    if (back) set(back);
    else h.hide();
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
        if (charge.tapped) void composeCancel().catch(() => {});
        charge = null;
      }
      leaveComposer(true);
    },
    busy,
    /** A Charge was tapped and its Composer waits on the target: the keys typed meanwhile are kept for it. */
    tapped: () => charge?.tapped === true,
    /** The field the Rewrites on show came from, to tell when the writer moved on. */
    source: () => source,
  };
}

export type Rewrites = ReturnType<typeof createRewrites>;
