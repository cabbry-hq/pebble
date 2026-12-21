import "~/host";
import "@/components/island/island.css";
import "./island.css";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import ReactDOM from "react-dom/client";
import { Island } from "@/components/island/Island";
import { loadIslandFont } from "@/components/island/IslandApp";
import { useResolvedTheme } from "@/lib/theme";
import { onCharge, onField, onIslandKey, onMoving } from "~/native";
import { desktopController } from "./controller";
import { watchPrefs } from "./prefs";
import { watchRegion } from "./region";
import { createDesktopSession } from "./session";
import { startTray } from "./tray";

/**
 * The Island on desktop: one transparent window over the monitor with the
 * caret, which lets the pointer through (on Linux, everywhere but over the
 * Island, `region.ts`) and takes the keyboard only for the Composer. The Rust side moves it there and reports the field; the shared
 * Island draws itself at the word, as it does on a web page.
 */
function DesktopIsland() {
  const [session] = useState(createDesktopSession);
  // The VM tests (built with the fake AI) read the session over Chromium's debugging port.
  if (import.meta.env.VITE_PEBBLE_FAKE_AI === "1") Object.assign(window, { pebble: session });
  const now = useSyncExternalStore(session.store.subscribe, session.store.get);
  useEffect(() => {
    const stops = [
      onField((f) => void session.onField(f)),
      onIslandKey(session.onKey),
      onCharge(session.rewrites.onCharge),
      onMoving(session.marks.moving),
    ];
    const stopMarks = session.marks.watch();
    const stopPrefs = watchPrefs(session.store, session.hide);
    const stopTray = startTray(session.store);
    const stopRegion = watchRegion();
    // While the Composer has the keyboard, the overlay takes the pointer too:
    // a click beside the Island closes it, and going to another window does.
    const away = (e: PointerEvent) => {
      if (session.store.get().state.kind !== "composer") return;
      if (!(e.target instanceof Element && e.target.closest("[popover]"))) session.rewrites.closeComposer();
    };
    // Windows hands the keyboard over with a blur and a focus or two: the
    // Composer closes only if the window is still without focus a moment later.
    const blurred = () => {
      const run = session.rewrites.composerRun();
      setTimeout(() => {
        if (!document.hasFocus()) session.rewrites.blurred(run);
      }, 150);
    };
    window.addEventListener("pointerdown", away);
    window.addEventListener("blur", blurred);
    return () => {
      for (const stop of stops) void stop.then((unlisten) => unlisten());
      stopPrefs();
      stopTray();
      stopRegion();
      stopMarks();
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("blur", blurred);
    };
  }, [session]);
  const controller = useMemo(() => desktopController(session, now), [session, now]);
  const theme = useResolvedTheme();
  return (
    <div className={theme === "dark" ? "dark" : undefined} style={{ display: "contents", colorScheme: theme }}>
      <Island controller={controller} />
    </div>
  );
}

loadIslandFont();
ReactDOM.createRoot(document.getElementById("island")!).render(<DesktopIsland />);
