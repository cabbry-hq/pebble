import type { Requests, RewriteEvent, RewriteRequest } from "@/lib/messages";

/** One key's change, as `chrome.storage.onChanged` reports it. */
export interface StorageChange {
  oldValue?: unknown;
  newValue?: unknown;
}

/** Where settings live: `chrome.storage.local` in the extension, the settings file on desktop. */
export interface HostStorage {
  /** The values stored under `keys`; every stored value when `keys` is null. Missing keys are left out. */
  get(keys: readonly string[] | null): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(keys: readonly string[]): Promise<void>;
  /** Changes from anywhere (this page, another window, the background), until the returned stop. */
  onChanged(listener: (changes: Record<string, StorageChange>) => void): () => void;
}

/**
 * Everything the shared code needs from the platform it runs on. The
 * extension implements it with `chrome.*`, the desktop app with Tauri; the
 * code in this package reaches neither directly.
 */
/** An Electron app with a launcher, by the launcher's file name. */
export interface ElectronApp {
  id: string;
  name: string;
  /** Starts with the switch from now on. */
  on: boolean;
  /** Running now the other way: it takes effect once the app is quit and opened again. */
  restart: boolean;
}

export interface PebbleHost {
  readonly kind: "extension" | "desktop";
  /** The extension: the browser it's in, as the writer knows it ("Chrome", "Firefox"). */
  readonly browserName?: string;
  readonly storage: HostStorage;
  /** A one-shot request to wherever the engines run (the background worker, or this webview). */
  request<K extends keyof Requests>(type: K, args: Requests[K]["args"]): Promise<Requests[K]["result"]>;
  /**
   * Stream Rewrites for `req` into `onEvent`, which hears partials, then one
   * done or error, possibly before it returns. Returns a stop, which ends the
   * stream quietly (no further events). Throws when the stream can't start.
   */
  rewrite(req: RewriteRequest, onEvent: (event: RewriteEvent) => void): () => void;
  /** False once this code is orphaned (the extension reloaded under an open tab). */
  alive(): boolean;
  /** A file shipped with the app, as a URL to fetch: "/words/ranked.txt", "/harper/harper.wasm". */
  assetUrl(path: string): string;
  /** Open a web page (checkout, the customer portal) in the browser. */
  openUrl(url: string): Promise<void>;
  /** Close the page this code runs in (onboarding's last step): its tab, or its window. */
  closeWindow(): Promise<void>;
  /** Open setup (onboarding) again, from Settings. */
  openOnboarding(): Promise<void>;
  /** Desktop: whether Pebble starts when the writer signs in to the computer. */
  readonly startAtLogin?: {
    get(): Promise<boolean>;
    set(on: boolean): Promise<void>;
  };
  /**
   * Firefox: Mozilla counts settings sent to Pebble's sync server as data the
   * writer allows ("technicalAndInteraction", which it only takes as optional).
   * `ask` must run straight from a click; `allowed` checks it, since the writer
   * can take it back in Firefox's add-on settings.
   */
  readonly dataConsent?: {
    allowed(): Promise<boolean>;
    ask(): Promise<boolean>;
  };
  /**
   * What Pebble needs from the system before it sees other apps' text: on
   * the Mac, macOS's Accessibility permission (`openSettings` opens System
   * Settings where the writer allows it); on Linux, Pebble's GNOME extension
   * (`openSettings` installs it and turns it on, which takes effect at the
   * next login) or, on KDE Plasma, Pebble as Plasma's input method
   * (`openSettings` makes it so at once, or rejects with why it can't).
   */
  readonly accessibility?: {
    readonly kind: "mac" | "gnome" | "kde";
    allowed(): Promise<boolean>;
    openSettings(): Promise<void>;
  };
  /**
   * Linux: the Electron apps installed (Slack, Discord, Obsidian), which show
   * Pebble their text only when they start with Chromium's accessibility
   * switch. `set` puts it in the app's launcher, or takes it out, from the
   * app's next start. Absent elsewhere: the Mac and Windows need nothing.
   */
  readonly electronApps?: {
    list(): Promise<ElectronApp[]>;
    set(id: string, on: boolean): Promise<void>;
  };
  /**
   * Desktop: save `text` as a file where the writer chooses (the system's Save
   * dialog, `name` filled in). False when they cancelled. Absent where a
   * download does it (the extension).
   */
  saveFile?(name: string, text: string): Promise<boolean>;
  /** How this install names itself in Polar's list of where a key is used: "Pebble in Chrome on Windows". */
  deviceLabel(): Promise<string>;
}

let current: PebbleHost | null = null;

/** Called once per page or worker, before anything else touches storage or sends a request. */
export function setHost(host: PebbleHost): void {
  current = host;
}

/** The browser whose sync and sign-in the extension's settings speak of. Desktop speaks of the Chrome extension. */
export const browserName = (): string => current?.browserName ?? "Chrome";

export function host(): PebbleHost {
  if (!current) throw new Error("Pebble: setHost() must run before the shared code is used.");
  return current;
}
