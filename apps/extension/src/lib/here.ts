import { browser } from "#imports";

/** The popup's question to the page's content script: are you running here? */
export const HERE = "pebble:here";
export interface HereReply {
  /** A site rule keeps Pebble off this page (an editor that hides its text). */
  off: boolean;
}

/** A frame's question to the background: the host of the tab it's in. The answer is a host name, or null. */
export const TAB_HOST = "pebble:tab-host";

/**
 * The host of the tab this frame is in, from the background (a frame from
 * another site can't read its parent's address). Null when it can't be had.
 */
export async function askTabHost(): Promise<string | null> {
  try {
    const host = (await browser.runtime.sendMessage({ type: TAB_HOST })) as unknown;
    return typeof host === "string" && host ? host : null;
  } catch {
    return null;
  }
}

/** Background side: answers TAB_HOST with the host of the tab the asking frame is in. */
export function answerTabHost(): void {
  browser.runtime.onMessage.addListener((message: unknown, sender, reply) => {
    if ((message as { type?: string } | null)?.type !== TAB_HOST) return;
    let host: string | null = null;
    try {
      const url = new URL(sender.tab?.url ?? "");
      if (url.protocol === "http:" || url.protocol === "https:") host = url.hostname;
    } catch {
      // No tab, or one with no address: the frame keeps its own.
    }
    reply(host);
  });
}

/** Where the active tab is, as far as Pebble is concerned. */
export type Place =
  /** Pebble runs here, and "Off here" is stored under this host. */
  | { kind: "site"; host: string }
  /** A file opened from the computer, with file access allowed. Works, but has no site to turn off. */
  | { kind: "file" }
  /** The browser's own pages (settings, new tab, other extensions): closed to extensions. */
  | { kind: "browser" }
  /** The browser's extension store, which it closes to extensions. */
  | { kind: "store" }
  /** A local file, but Pebble hasn't been allowed into files (Chrome asks the person). */
  | { kind: "file-blocked" }
  /** A local file in Firefox, which lets no extension into files. */
  | { kind: "file-closed" }
  /** A site rule keeps Pebble off (Google Docs and friends). */
  | { kind: "sits-out"; host: string }
  /** A web page opened before Pebble was installed or reloaded: Pebble isn't in it yet. */
  | { kind: "reload"; tabId: number };

const STORE_HOSTS = import.meta.env.FIREFOX
  ? ["addons.mozilla.org"]
  : ["chromewebstore.google.com", "chrome.google.com", "microsoftedge.microsoft.com"];
/** Mozilla's other sites that Firefox closes to extensions, as it does its own pages. */
const CLOSED_HOSTS = import.meta.env.FIREFOX ? ["accounts.firefox.com", "support.mozilla.org"] : [];

/** True for the extension stores, which browsers close to extensions whatever their permissions. */
export function isStore(url: URL): boolean {
  if (!STORE_HOSTS.includes(url.hostname)) return false;
  return url.hostname !== "chrome.google.com" || url.pathname.startsWith("/webstore");
}

/** Asks the tab's top frame whether Pebble runs there. Null: nobody answered. */
async function ask(tabId: number): Promise<HereReply | null> {
  try {
    const reply = (await browser.tabs.sendMessage(tabId, { type: HERE }, { frameId: 0 })) as HereReply | undefined;
    return reply ?? null;
  } catch {
    return null;
  }
}

/** Works out what Pebble can do in the tab. */
export async function placeOf(tab: { id?: number; url?: string; status?: string }): Promise<Place> {
  let url: URL;
  try {
    url = new URL(tab.url ?? "");
  } catch {
    return { kind: "browser" };
  }
  const web = url.protocol === "http:" || url.protocol === "https:";
  if (url.protocol === "file:") {
    if (import.meta.env.FIREFOX) return { kind: "file-closed" };
    if (!(await browser.extension.isAllowedFileSchemeAccess())) return { kind: "file-blocked" };
  } else if (!web || CLOSED_HOSTS.includes(url.hostname)) {
    return { kind: "browser" };
  }
  if (web && isStore(url)) return { kind: "store" };
  if (tab.id === undefined) return { kind: "browser" };

  const reply = await ask(tab.id);
  // Still loading: the content script may not be in yet. Assume it will be.
  if (!reply && tab.status === "loading") return web ? { kind: "site", host: url.hostname } : { kind: "file" };
  if (!reply) return { kind: "reload", tabId: tab.id };
  if (!web) return { kind: "file" };
  return reply.off ? { kind: "sits-out", host: url.hostname } : { kind: "site", host: url.hostname };
}
