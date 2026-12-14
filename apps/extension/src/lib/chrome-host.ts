import { browser } from "#imports";
import { quietly } from "@/lib/extension-context";
import type { PebbleHost } from "@/lib/host";
import type { Requests, RewriteEvent } from "@/lib/messages";

/** Streaming Rewrites go over a long-lived port (see the background). */
export const REWRITE_PORT = "rewrite";

/** The browser this build is for, as the writer knows it. Chrome's build also runs in Edge and the like. */
export const BROWSER = import.meta.env.FIREFOX ? "Firefox" : "Chrome";

/** What Pro sync sends, in Mozilla's words: optional in wxt.config.ts, asked for when sync turns on. */
const SYNC_DATA = ["technicalAndInteraction"];

type Envelope = { [K in keyof Requests]: { type: K; args: Requests[K]["args"] } }[keyof Requests];
export type Reply = { ok: true; result: unknown } | { ok: false; error: string };

/**
 * The shared code's host in the extension: chrome.storage.local, messages and
 * a port to the background worker. Pages and the content script use all of
 * it; `openUrl` and `deviceLabel` need the tabs and runtime APIs a content
 * script lacks, so they're only called from the background and extension pages.
 */
export const chromeHost: PebbleHost = {
  kind: "extension",
  browserName: BROWSER,
  storage: {
    get: (keys) => browser.storage.local.get(keys ? [...keys] : null),
    set: (items) => browser.storage.local.set(items),
    remove: (keys) => browser.storage.local.remove([...keys]),
    onChanged(listener) {
      const onChanged = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, area: string) => {
        if (area === "local") listener(changes);
      };
      browser.storage.onChanged.addListener(onChanged);
      return () => quietly(() => browser.storage.onChanged.removeListener(onChanged));
    },
  },

  async request(type, args) {
    const reply = (await browser.runtime.sendMessage({ type, args } as Envelope)) as Reply | undefined;
    if (!reply) throw new Error("The extension restarted. Reload the page.");
    if (!reply.ok) throw new Error(reply.error);
    return reply.result as never;
  },

  rewrite(req, onEvent) {
    let port: ReturnType<typeof browser.runtime.connect>;
    try {
      port = browser.runtime.connect({ name: REWRITE_PORT });
    } catch {
      throw new Error("The extension was updated. Reload this page to use it.");
    }
    let over = false;
    const end = () => {
      over = true;
      quietly(() => port.disconnect());
    };
    port.onMessage.addListener((event: RewriteEvent) => {
      if (over) return;
      if (event.type !== "partial") end();
      onEvent(event);
    });
    // Not called for our own disconnect: only when the worker or the stream died.
    port.onDisconnect.addListener(() => {
      if (over) return;
      over = true;
      onEvent({ type: "error", code: "stopped", message: "The request stopped. Charge again." });
    });
    // A chrome.runtime.Port, not window.postMessage: it has no target origin.
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    port.postMessage(req);
    return end;
  },

  // Mozilla's data_collection permission; Chrome declares the same in the Web Store's form instead.
  dataConsent: import.meta.env.FIREFOX
    ? {
        allowed: () => browser.permissions.contains({ data_collection: SYNC_DATA } as never),
        ask: () => browser.permissions.request({ data_collection: SYNC_DATA } as never),
      }
    : undefined,

  alive() {
    try {
      return !!browser.runtime?.id;
    } catch {
      return false;
    }
  },

  assetUrl: (path) => browser.runtime.getURL(path as never),

  async openUrl(url) {
    await browser.tabs.create({ url });
  },

  async closeWindow() {
    const tab = await browser.tabs.getCurrent();
    if (tab?.id !== undefined) await browser.tabs.remove(tab.id);
    else window.close();
  },

  async openOnboarding() {
    await browser.tabs.create({ url: browser.runtime.getURL("/onboarding.html") });
  },

  async deviceLabel() {
    // Firefox: the OS is device information, which Mozilla takes only as optional data.
    if (import.meta.env.FIREFOX) return `Pebble in ${BROWSER}`;
    const names: Record<string, string> = { mac: "Mac", win: "Windows", linux: "Linux", cros: "ChromeOS" };
    const { os } = await browser.runtime.getPlatformInfo();
    return `Pebble in ${BROWSER} on ${names[os] ?? os}`;
  },
};
