import { relaunch } from "@tauri-apps/plugin-process";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { isMac } from "@/lib/keys";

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
 * Pebble's updates, from downloads.cabbry.com (tauri.conf.json), signed with
 * the key whose public half is there. Found at start (at sign-in, before the
 * writer is typing), a new version goes in at once and Pebble restarts. Found
 * later, it waits: `onReady` puts "Restart to update" in the tray. A Mac
 * swaps the app on disk as soon as it's downloaded, so the next start has it
 * either way; Windows runs the installer only on restart, which closes
 * Pebble, updates it with a progress bar and starts it again.
 */
export function startUpdates(onReady: () => void): Updates {
  let waiting: Update | null = null;
  let looking = false;
  async function apply() {
    if (!waiting) return;
    if (isMac) await relaunch();
    else await waiting.install();
  }
  async function look(atStart: boolean) {
    if (looking || waiting) return;
    looking = true;
    try {
      const update = await check();
      if (!update) return;
      await update.download();
      if (isMac) await update.install();
      waiting = update;
      if (atStart) await apply();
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
