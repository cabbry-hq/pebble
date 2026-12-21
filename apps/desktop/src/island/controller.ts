import type { IslandController } from "@/components/island/use-island";
import type { DesktopSession } from "./session";
import type { DesktopIslandState } from "./store";

const nothing = () => {};

/** The shared Island's controller over the desktop session. Learn isn't on desktop. */
export function desktopController(session: DesktopSession, now: DesktopIslandState): IslandController {
  const { rewrites } = session;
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
    highlightChanges: now.prefs.highlightChanges,
    chargeKey: now.prefs.chargeKey,
    // Differs from the extension: no Learn (Esc twice) yet; Rust would have to keep the second Esc.
    learnable: false,
    noKeys: false,
    preferAbove: now.preferAbove,
    history: now.history,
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
    submitInstruction: (instruction) => rewrites.submitInstruction(instruction),
    cancelComposer: () => rewrites.cancelComposer(),
    backToRewrites: () => rewrites.cancelComposer(),
    refine: () => rewrites.refine(),
    moveRewrite: (delta) => rewrites.move(delta),
    // Differs from the extension: no "Close the rewrites after" (`linger`); on Windows and macOS
    // the Island takes clicks only in the Composer (`region.ts`).
    applyRewrite: (index, mode) => rewrites.apply(index, mode),
    styles: now.styles,
    styleId: now.styleId,
    cycleStyle(delta) {
      const { styles, styleId } = session.store.get();
      if (styles.length < 2) return;
      const at = Math.max(
        0,
        styles.findIndex((st) => st.id === styleId),
      );
      session.store.set({ styleId: styles[(at + delta + styles.length) % styles.length].id });
    },
    setStyle(id) {
      if (session.store.get().styles.some((st) => st.id === id)) session.store.set({ styleId: id });
    },
    styleMenu: (close) => rewrites.styleMenu(close),
    openSettings: () => rewrites.openSettings(),
    // Styles open on the app the Composer is in, to give it a Style of its own.
    openStyles() {
      const app = rewrites.source()?.app;
      rewrites.openSettings(app ? `/styles?site=${encodeURIComponent(app)}` : "/styles");
    },
  };
}
