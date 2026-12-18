import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { setHost, type ElectronApp, type PebbleHost } from "@/lib/host";
import { isKde, isLinux, isMac } from "@/lib/keys";
import type { Handlers } from "@/lib/messages";
import { startLicense } from "@/lib/pro/license";
import { createServices, runRewrite } from "@/lib/services";
import { startSync } from "@/lib/sync/engine";
import { fakeAi } from "./host/fake-ai";
import { routeFetchThroughRust } from "./host/fetch";
import { answerForIsland, IN_ISLAND, inIsland } from "./host/relay";
import { fileStorage } from "./host/storage";
import { openLink } from "./native";

/**
 * The shared code's host on desktop. The engines run in each window that
 * uses them, so a request is a function call, not a message; settings are one
 * file every window shares, and web requests go out through Rust.
 */
let services: Handlers | null = null;
/** How often the running app looks for other devices' changes. */
const SYNC_EVERY_MS = 5 * 60 * 1000;
/** Settings or setup in its own window, opened once and brought forward after that. */
const openPage = (page: "settings" | "onboarding", path?: string) => invoke<void>("open_page", { page, path });

const handlers = (): Handlers =>
  (services ??= createServices({
    // ChatGPT sends the browser back to localhost:1455, where Rust listens for it.
    catchRedirect: (url) => invoke<string>("catch_redirect", { url }),
    openSettings: (path) => openPage("settings", path),
    uiLanguage: () => navigator.language,
  }));

const inIslandWindow = getCurrentWindow().label === "island";

async function run(type: keyof Handlers, args: unknown): Promise<unknown> {
  const handler = handlers()[type] as (a: unknown) => unknown;
  return handler(args);
}

export const desktopHost: PebbleHost = {
  kind: "desktop",
  storage: fileStorage(),

  async request(type, args) {
    if (IN_ISLAND.has(type) && !inIslandWindow) return (await inIsland(type, args)) as never;
    return (await run(type, args)) as never;
  },

  rewrite(req, onEvent) {
    const controller = new AbortController();
    void runRewrite(req, onEvent, controller.signal);
    return () => controller.abort();
  },

  alive: () => true,
  // The words and Harper's wasm (copied in by vite.config.ts) are bundled with the window's own files.
  assetUrl: (path) => path,
  openUrl: (url) => openLink(url),
  closeWindow: () => getCurrentWindow().close(),
  openOnboarding: () => openPage("onboarding"),
  startAtLogin: {
    get: () => invoke<boolean>("start_at_login"),
    set: (on) => invoke<void>("set_start_at_login", { on }),
  },
  accessibility:
    isMac || isLinux
      ? {
          kind: isMac ? "mac" : isKde ? "kde" : "gnome",
          allowed: () => invoke<boolean>("accessibility", { open: false }),
          openSettings: () => invoke<boolean>("accessibility", { open: true }).then(() => {}),
        }
      : undefined,
  electronApps: isLinux
    ? {
        list: () => invoke<ElectronApp[]>("electron_apps"),
        set: (id, on) => invoke<void>("set_electron_app", { id, on }),
      }
    : undefined,
  saveFile: (name, text) => invoke<boolean>("save_file", { name, contents: text }),
  deviceLabel: () => Promise.resolve(isMac ? "Pebble for Mac" : isLinux ? "Pebble for Linux" : "Pebble for Windows"),
};

routeFetchThroughRust();
setHost(import.meta.env.VITE_PEBBLE_FAKE_AI === "1" ? fakeAi(desktopHost) : desktopHost);
// The Island's window lives as long as the app: it keeps the licence fresh (checked hourly) and syncs.
if (inIslandWindow) {
  answerForIsland(run);
  startLicense();
  startSync((tick) => {
    const timer = setInterval(tick, SYNC_EVERY_MS);
    return () => clearInterval(timer);
  });
}
