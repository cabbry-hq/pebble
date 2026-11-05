import "./style.css";
import { HotkeysProvider, type CustomHotkeys } from "@tanstack/react-hotkeys";
import { useEffect, useState } from "react";
import ReactDOM from "react-dom/client";
import { Island } from "@/components/island/Island";
import { IslandKeys } from "@/components/island/IslandKeys";
import { useIsland } from "@/components/island/use-island";
import { setMirrorHost } from "@/lib/field/caret";
import { focusedEditable } from "@/lib/field/field";
import { quietly } from "@/lib/extension-context";
import { appHotkeys } from "@/lib/hotkeys";
import { useResolvedTheme } from "@/lib/theme";
import * as settings from "@/lib/storage";

export default defineContentScript({
  matches: ["<all_urls>"],
  // Google Docs draws text on a canvas; there is no Field to help with.
  excludeMatches: ["*://docs.google.com/*"],
  allFrames: true,
  cssInjectionMode: "ui",

  async main(ctx) {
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
      position: "inline",
      anchor: "html",
      append: "last",
      // Keys typed in the Composer must not reach the page's shortcut handlers.
      isolateEvents: ["keydown", "keyup", "keypress", "input", "beforeinput"],
      onMount(container, shadow, host) {
        setMirrorHost(shadow);
        const root = ReactDOM.createRoot(container);
        root.render(<App host={host} />);
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });
    ui.mount();
  },
});

function App({ host }: { host: HTMLElement }) {
  const controller = useIsland(host);
  const [custom, setCustom] = useState<CustomHotkeys | undefined>(undefined);
  useEffect(() => {
    void settings.customHotkeys.getValue().then((v) => setCustom(v as CustomHotkeys));
    const unwatch = settings.customHotkeys.watch((v) => setCustom((v ?? {}) as CustomHotkeys));
    return () => quietly(unwatch);
  }, []);

  const theme = useResolvedTheme();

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
    const url = browser.runtime.getURL("/fonts/geist.woff2");
    const face = new FontFace("Dyslexia Geist", `url(${url}) format("woff2")`, {
      weight: "100 900",
      style: "normal",
      display: "swap",
    });
    document.fonts.add(face);
    void face.load().catch(() => {});
  } catch {
    // Strict CSP pages may refuse it; the system font is a fine fallback.
  }
}
