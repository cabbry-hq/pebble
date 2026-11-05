import { HotkeysProvider, type CustomHotkeys } from "@tanstack/react-hotkeys";
import { createRootRoute, Outlet, useMatches } from "@tanstack/react-router";
import { useCallback, useEffect } from "react";
import { appHotkeys } from "@/lib/hotkeys";
import * as settings from "@/lib/storage";
import { preloadStored, useStored } from "@/lib/use-stored";
import { Shell } from "../layout";

export const Route = createRootRoute({
  loader: () => preloadStored([settings.customHotkeys, settings.theme]),
  component: Root,
});

function Root() {
  const [custom, setCustom] = useStored(settings.customHotkeys);
  const onCustomHotkeysChange = useCallback(
    (next: CustomHotkeys) => setCustom(next as Record<string, unknown>),
    [setCustom],
  );

  const title = useMatches({ select: (matches) => matches.findLast((m) => m.staticData.title)?.staticData.title });
  useEffect(() => {
    document.title = title ? `${title} · Pebble settings` : "Pebble settings";
  }, [title]);

  return (
    <HotkeysProvider
      appHotkeys={appHotkeys}
      customHotkeys={custom as CustomHotkeys | undefined}
      onCustomHotkeysChange={onCustomHotkeysChange}
    >
      <Shell>
        <Outlet />
      </Shell>
    </HotkeysProvider>
  );
}
