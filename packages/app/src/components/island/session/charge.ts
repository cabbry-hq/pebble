import { blank } from "@/lib/field/edit";
import type { RewriteRequest } from "@/lib/messages";
import { pageHost } from "@/lib/sites";
import { openComposer, startRequest } from "./requests";
import { anchorAtCaret, islandState, setState, type IslandSession } from "./session";
import { pageContext } from "./text";

/** How long the Charge key must stay down, alone, before the Charge shows. */
export const ALT_SETTLE_MS = 100;

function fireCharge(s: IslandSession): void {
  const c = s.charge;
  if (!c) return;
  c.fired = true;
  const req: RewriteRequest =
    c.before.kind === "rewrites" && s.lastRequest
      ? s.lastRequest // Charging over Rewrites asks again.
      : { targetText: s.target!.text, context: pageContext(), host: pageHost() };
  void startRequest(s, { ...req });
}

/** The Charge key went down in the Field: start a Charge. False when there's nothing to Charge. */
export function startCharge(s: IslandSession): boolean {
  const f = s.field;
  const { prefs } = s.store.getState();
  if (!f || !prefs.rewrites) return false;
  const before = islandState(s);
  if (before.kind !== "rewrites") {
    const t = f.captureTarget();
    if (!t) return false;
    s.target = t;
    s.applied = null;
    s.restoreSelection = null;
  }
  // The total hold time is unchanged: the fill covers what's left after the settle.
  const ms = prefs.chargeMs;
  if (before.kind !== "rewrites" && blank(s.target?.text ?? "")) {
    // Nothing to rewrite: after the settle, go straight to the Composer so the
    // writer can ask for new text. A tap gets there through keyup instead.
    const show = window.setTimeout(() => {
      const c = s.charge;
      if (!c || c.fired) return;
      s.charge = null;
      openComposer(s, before);
    }, ALT_SETTLE_MS);
    s.charge = { timer: -1, show, started: performance.now(), before, fired: false };
    return true;
  }
  const show = window.setTimeout(() => {
    const c = s.charge;
    if (!c || c.fired) return;
    c.show = undefined;
    anchorAtCaret(s);
    setState(s, { kind: "charging", ms: Math.max(ms - ALT_SETTLE_MS, 100) });
  }, ALT_SETTLE_MS);
  s.charge = {
    timer: window.setTimeout(() => fireCharge(s), ms),
    show,
    started: performance.now(),
    before,
    fired: false,
  };
  return true;
}

export function cancelCharge(s: IslandSession): void {
  const c = s.charge;
  if (!c || c.fired) return;
  window.clearTimeout(c.timer);
  s.charge = null;
  if (c.show !== undefined) {
    // Still pending: nothing was shown, so there's nothing to undo.
    window.clearTimeout(c.show);
    return;
  }
  setState(s, c.before.kind === "rewrites" || c.before.kind === "candidates" ? c.before : { kind: "hidden" });
}

/** The Charge key came up before the Charge fired: open the Composer instead of sending. */
export function releaseCharge(s: IslandSession): boolean {
  const c = s.charge;
  if (!c || c.fired) return false;
  window.clearTimeout(c.timer);
  window.clearTimeout(c.show);
  s.charge = null;
  openComposer(s, c.before);
  return true;
}
