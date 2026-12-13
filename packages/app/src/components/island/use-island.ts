import { useEffect, useMemo, useState } from "react";
import { useStore } from "zustand";
import { controllerFor, controllerParts, type IslandController } from "./session/controller";
import { followFieldMoves } from "./session/field-moves";
import { followField } from "./session/host";
import { startMarks } from "./session/marks";
import { listenToPage } from "./session/page-events";
import { watchSeen } from "./session/seen";
import { createSession } from "./session/session";
import { watchSettings } from "./session/settings";

export type { IslandController } from "./session/controller";
export { styleChoice } from "./session/text";

/**
 * The Island on this page. Its working state lives in a session outside
 * React (a zustand store plus the Field, timers and stream); this hook only
 * starts it, and re-renders when the store changes.
 */
export function useIsland(shadowHost: HTMLElement, options: { noKeys?: boolean } = {}): IslandController {
  const [{ session, parts }] = useState(() => {
    const s = createSession(shadowHost, !!options.noKeys);
    return { session: s, parts: controllerParts(s) };
  });
  useEffect(() => {
    const stopSettings = watchSettings(session);
    const stopPage = listenToPage(session);
    const stopMarks = startMarks(session);
    const stopHost = followField(session);
    const stopMoves = followFieldMoves(session);
    const stopSeen = watchSeen(session);
    return () => {
      stopSeen();
      stopMoves();
      stopHost();
      stopSettings();
      stopPage();
      stopMarks();
    };
  }, [session]);
  const st = useStore(session.store);
  return useMemo(() => controllerFor(session, parts, st), [session, parts, st]);
}
