import "~/host";
import "@/components/island/island.css";
import "./island.css";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import ReactDOM from "react-dom/client";
import { Island } from "@/components/island/Island";
import { loadIslandFont } from "@/components/island/IslandApp";
import { useResolvedTheme } from "@/lib/theme";
import { onField, onIslandKey } from "~/native";
import { desktopController } from "./controller";
import { createDesktopSession } from "./session";

/**
 * The Island on desktop: one transparent window over the monitor with the
 * caret, which never takes focus and lets the pointer through. The Rust side
 * moves it there and reports the field; the shared Island draws itself at the
 * word, as it does on a web page.
 */
function DesktopIsland() {
  const [session] = useState(createDesktopSession);
  const now = useSyncExternalStore(session.store.subscribe, session.store.get);
  useEffect(() => {
    const stops = [onField((f) => void session.onField(f)), onIslandKey(session.onKey)];
    return () => {
      for (const stop of stops) void stop.then((unlisten) => unlisten());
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
