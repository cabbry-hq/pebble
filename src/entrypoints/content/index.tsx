// Both inlined into the bundle: a page never loads a chrome-extension:// URL
// for the Island, so nothing needs to be web-accessible (sites can't probe for
// it) and Chrome has no cross-origin load to complain about.
import islandCss from "./style.css?inline";
import geistFont from "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?inline";
import { HotkeysProvider, type CustomHotkeys } from "@tanstack/react-hotkeys";
import { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { Island } from "@/components/island/Island";
import { IslandKeys } from "@/components/island/IslandKeys";
import { useIsland } from "@/components/island/use-island";
import { setMirrorHost } from "@/lib/field/caret";
import { focusedEditable, setSiteIgnore } from "@/lib/field/field";
import { quietly } from "@/lib/extension-context";
import { siteRule } from "@/lib/sites";
import { appHotkeys } from "@/lib/hotkeys";
import { useResolvedTheme } from "@/lib/theme";
import * as settings from "@/lib/storage";

export default defineContentScript({
  matches: ["<all_urls>"],
  // Site quirks (including where to stay off) live in src/lib/sites/, not here.
  allFrames: true,
  // Editors like TinyMCE and Proton Mail type inside an about:blank iframe.
  matchAboutBlank: true,
  matchOriginAsFallback: true,
  cssInjectionMode: "manual",

  async main(ctx) {
    // Per-site behaviour lives in src/lib/sites/ (e.g. off in Google Docs).
    const site = siteRule();
    if (site?.off) return;
    setSiteIgnore(site?.ignore);

    // Mount lazily: most pages and frames never get a text field focused.
    const firstField = () =>
      new Promise<void>((resolve) => {
        if (focusedEditable()) return resolve();
        const onFocus = () => {
          if (!focusedEditable()) return;
          document.removeEventListener("focusin", onFocus, true);
          resolve();
        };
        document.addEventListener("focusin", onFocus, true);
        ctx.onInvalidated(() => document.removeEventListener("focusin", onFocus, true));
      });
    await firstField();
    if (ctx.isInvalid) return;

    loadFont();
    const ui = await createShadowRootUi(ctx, {
      name: "dyslexia-island",
      // Tokens are written for :root; inside the shadow root they belong on :host.
      css: islandCss.replaceAll(":root", ":host"),
      position: "inline",
      anchor: "html",
      append: "last",
      // Keys typed in the Composer must not reach the page's shortcut handlers.
      isolateEvents: ["keydown", "keyup", "keypress", "input", "beforeinput"],
      onMount(container, shadow, host) {
        setMirrorHost(shadow);
        const root = ReactDOM.createRoot(container);
        root.render(<App host={host} noKeys={!!site?.noKeys} />);
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    ui.mount();
  },
});

function App({ host, noKeys }: { host: HTMLElement; noKeys: boolean }) {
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
      </div>
    </HotkeysProvider>
  );
}

/**
 * `@font-face` inside a shadow root is ignored, so the Island's font is added
 * to the page's font set under a name no site will use.
 */
function loadFont() {
  try {
    // The font's bytes, not a URL: no request for the page to block or log.
    const bytes = Uint8Array.from(atob(geistFont.slice(geistFont.indexOf(",") + 1)), (c) => c.charCodeAt(0));
    const face = new FontFace("Dyslexia Geist", bytes, {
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
