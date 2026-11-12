import type { IslandController } from "@/components/island/use-island";
import type { DesktopSession } from "./session";
import type { DesktopIslandState } from "./store";

const nothing = () => {};

/**
 * The shared Island's controller over the desktop session. What milestone 2
 * doesn't do yet (Rewrites, the Composer, Styles, Learn) is inert here.
 */
export function desktopController(session: DesktopSession, now: DesktopIslandState): IslandController {
  return {
    state: now.state,
    anchor: () => session.store.get().anchor,
    anchorTick: now.anchorTick,
    // The overlay never scrolls, but it resizes when it moves to another monitor.
    onViewportChange(listener) {
      const resized = () => listener(true);
      window.addEventListener("resize", resized);
      return () => window.removeEventListener("resize", resized);
    },
    enabled: true,
    highlightChanges: true,
    chargeKey: "Alt",
    learnable: false,
    noKeys: false,
    preferAbove: false,
    history: [],
    next: () => session.step(1),
    previous: () => session.step(-1),
    pick: (index) => session.pick(index),
    acceptHighlighted(suffix) {
      const st = session.store.get().state;
      if (st.kind === "candidates" && st.highlight >= 0) session.pick(st.highlight, suffix);
    },
    leavePickMode: () => session.leavePick(),
    dismiss: () => session.dismiss(),
    learn: nothing,
    submitInstruction: nothing,
    cancelComposer: () => session.hide(),
    backToRewrites: nothing,
    refine: nothing,
    moveRewrite: nothing,
    applyRewrite: () => Promise.resolve(false),
    styles: [],
    styleId: undefined,
    cycleStyle: nothing,
    setStyle: nothing,
    styleMenu: nothing,
    openSettings: nothing,
    openStyles: nothing,
  };
}
