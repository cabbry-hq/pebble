import geistFont from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?inline";
import { HotkeysProvider, type CustomHotkeys } from "@tanstack/react-hotkeys";
import { useEffect, useState } from "react";
import { Island } from "@/components/island/Island";
import { IslandKeys } from "@/components/island/IslandKeys";
import { TipHost } from "@/components/island/tips";
import { useIsland } from "@/components/island/use-island";
import { quietly } from "@/lib/extension-context";
import { appHotkeys } from "@/lib/hotkeys";
import { useResolvedTheme } from "@/lib/theme";
import * as settings from "@/lib/storage";

/**
 * The live Island: watches the focused Field, talks to the word engine and the
 * AI through the background worker. Mounted in a shadow root by the content
 * script on every site, and by the onboarding page for its practice box
 * (content scripts never run on extension pages).
 */
export function IslandApp({ host, noKeys = false }: { host: HTMLElement; noKeys?: boolean }) {
  const controller = useIsland(host, { noKeys });
  const [custom, setCustom] = useState<CustomHotkeys | undefined>(undefined);
  useEffect(() => {
    void settings.customHotkeys.getValue().then((v) => setCustom(v as CustomHotkeys));
    const unwatch = settings.customHotkeys.watch((v) => setCustom((v ?? {}) as CustomHotkeys));
    return () => quietly(unwatch);
  }, []);

  const theme = useResolvedTheme({ site: true });

  return (
    <HotkeysProvider appHotkeys={appHotkeys} customHotkeys={custom}>
      <IslandKeys controller={controller} />
      {/* Tokens inherit through the DOM even into the top layer, so the theme class lives here. */}
      <div className={theme === "dark" ? "dark" : undefined} style={{ display: "contents", colorScheme: theme }}>
        <Island controller={controller} />
        <TipHost busy={controller.state.kind !== "hidden"} enabled={controller.enabled} />
      </div>
    </HotkeysProvider>
  );
}

let fontLoaded = false;

/**
 * `@font-face` inside a shadow root is ignored, so the Island's font is added
 * to the document's font set under a name no site will use.
 */
export function loadIslandFont() {
  if (fontLoaded) return;
  fontLoaded = true;
  try {
    // The font's bytes, not a URL: no request for the page to block or log.
    const bytes = Uint8Array.from(atob(geistFont.slice(geistFont.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    const face = new FontFace("Pebble Geist", bytes, {
      weight: "100 900",
      style: "normal",
      display: "swap",
    });
    document.fonts.add(face);
    void face.load().catch(() => {});
  } catch {
    // The system font is a fine fallback.
  }
}
