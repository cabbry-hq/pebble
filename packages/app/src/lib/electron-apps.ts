import { useCallback, useEffect, useRef, useState } from "react";
import { host, type ElectronApp } from "@/lib/host";

/**
 * The Electron apps setup and Settings offer to open up to Pebble (Linux),
 * read when shown. `apps` is null while they're looked for, and stays null
 * where the host has none to offer.
 */
export function useElectronApps() {
  const source = host().electronApps;
  const [apps, setApps] = useState<ElectronApp[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Only the latest look counts: an older one can answer after it.
  const looks = useRef(0);
  // One change at a time, in the order they were made, so the last one stands.
  const queue = useRef<Promise<unknown>>(Promise.resolve());

  const refresh = useCallback(() => {
    if (!source) return;
    const look = ++looks.current;
    source.list().then(
      (found) => look === looks.current && setApps(found),
      (e: unknown) => {
        if (look !== looks.current) return;
        setError(String(e));
        setApps((now) => now ?? []);
      },
    );
  }, [source]);
  useEffect(refresh, [refresh]);

  /** Turn each of `ids` on or off; what's shown follows what the launchers now say. */
  const set = useCallback(
    (ids: string[], on: boolean) => {
      if (!source || ids.length === 0) return Promise.resolve();
      setError(null);
      setApps((now) => now?.map((a) => (ids.includes(a.id) ? { ...a, on } : a)) ?? now);
      const run = queue.current.then(async () => {
        for (const id of ids) {
          try {
            await source.set(id, on);
          } catch (e) {
            setError(String(e));
          }
        }
        refresh();
      });
      queue.current = run;
      return run;
    },
    [source, refresh],
  );

  return { apps, error, set, refresh };
}

/** "Slack, Discord and Obsidian". */
export function namesOf(apps: ElectronApp[]): string {
  const names = apps.map((a) => a.name);
  return names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}
