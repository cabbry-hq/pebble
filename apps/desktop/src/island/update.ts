import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { isLinux, isMac } from "@/lib/keys";

/** How often a running Pebble looks for a new version. */
const EVERY_MS = 6 * 60 * 60 * 1000;
/** The first look, once Pebble has settled after starting. */
const FIRST_MS = 5_000;

/** A new version, downloaded and waiting for a restart. */
export interface Updates {
  /** The version waiting, or null. */
  ready(): string | null;
  /** Restart into it. */
  apply(): Promise<void>;
  stop(): void;
}

/**
 * Pebble's updates, from GitHub Releases (tauri.conf.json), signed with
 * the key whose public half is there. Found at start (at sign-in, before the
 * writer is typing), a new version goes in at once and Pebble restarts. Found
 * later, it waits: `onReady` puts "Restart to update" in the tray. A Mac
 * and a Linux AppImage swap the app on disk as soon as it's downloaded, so
 * the next start has it either way; Windows runs the installer only on
 * restart, which closes Pebble, updates it with a progress bar and starts it
 * again. A Linux package (.deb) asks for the writer's password to go in, so
 * it always waits for "Restart to update", never asking unbidden.
 */
const isAppImage = (globalThis as { __PEBBLE_APPIMAGE__?: boolean }).__PEBBLE_APPIMAGE__ === true;
const swapsOnDisk = isMac || (isLinux && isAppImage);
const asksFirst = isLinux && !isAppImage;
export function startUpdates(onReady: () => void): Updates {
  let waiting: Update | null = null;
  let looking = false;
  let applying = false;
  async function apply() {
    if (!waiting || applying) return;
    if (swapsOnDisk) return relaunch();
    applying = true;
    try {
      await waiting.install();
      // Windows' installer restarts Pebble itself; a package doesn't.
      if (isLinux) await relaunch();
    } catch (error) {
      // The password asked for wasn't given: "Restart to update" stays to try again.
      console.warn("Pebble: the update didn't go in:", error);
    } finally {
      applying = false;
    }
  }
  async function look(atStart: boolean) {
    if (looking || waiting) return;
    looking = true;
    try {
      const update = await check();
      if (!update) return;
      await update.download();
      if (swapsOnDisk) await update.install();
      waiting = update;
      if (atStart && !asksFirst) await apply();
      else onReady();
    } catch (error) {
      console.warn("Pebble: no update:", error);
    } finally {
      looking = false;
    }
  }
  // A development build has no release to compare with.
  if (import.meta.env.DEV) return { ready: () => null, apply, stop() {} };
  const first = setTimeout(() => void look(true), FIRST_MS);
  const timer = setInterval(() => void look(false), EVERY_MS);
  return {
    ready: () => waiting?.version ?? null,
    apply,
    stop() {
      clearTimeout(first);
      clearInterval(timer);
    },
  };
}
