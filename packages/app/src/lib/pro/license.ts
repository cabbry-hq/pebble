import { host } from "@/lib/host";
import * as settings from "@/lib/storage";
import { activate, CHECKOUT_URL, deactivate, KeyError, Offline, PORTAL_URL, validate } from "./polar";

/**
 * Background only. Pro is a license key from Polar (see polar.ts): pasted in
 * once, then checked again at most once a day, so a refund or a revoked key
 * ends Pro. Offline, the last answer stands.
 */
const RECHECK_MS = 24 * 60 * 60 * 1000;

/** What this install is called in Polar's list of places a key is used. */
const label = (): Promise<string> => host().deviceLabel();

/** Uses `key` on this browser. Throws a message for the writer when it can't. */
export async function activateKey(input: string): Promise<settings.License> {
  const key = input.trim();
  if (!key) throw new KeyError("Paste the license key from Polar's email.");
  const got = await activate(key, await label());
  const license: settings.License = {
    paid: true,
    key,
    activationId: got.activationId,
    displayKey: got.displayKey,
    checkedAt: Date.now(),
  };
  await settings.license.setValue(license);
  return license;
}

/** Forgets the key here, and frees this browser's place on it. */
export async function removeKey(): Promise<void> {
  const current = await settings.license.getValue();
  await settings.license.setValue({ paid: false });
  if (current.key && current.activationId) await deactivate(current.key, current.activationId);
}

/** Asks Polar about the key again. `force` skips the once-a-day wait. */
export async function refreshLicense(force = false): Promise<settings.License> {
  const current = await settings.license.getValue();
  if (current.source === "test" || !current.key) return current;
  if (!force && current.checkedAt && Date.now() - current.checkedAt < RECHECK_MS) return current;
  try {
    const got = await validate(current.key, current.activationId ?? null);
    await settings.license.setValue(
      got
        ? { ...current, paid: true, displayKey: got.displayKey || current.displayKey, checkedAt: Date.now() }
        : { ...current, paid: false, checkedAt: Date.now() },
    );
  } catch (error) {
    // Offline, or Polar is down: keep what we knew.
    if (!(error instanceof Offline || error instanceof KeyError)) throw error;
  }
  return settings.license.getValue();
}

/**
 * How often a copy that keeps running asks whether the day's check is due.
 * The extension's worker starts again often enough; the desktop's Island runs
 * for weeks, and checked once would keep a refunded key's Pro for good.
 */
const RECHECK_POLL_MS = 60 * 60 * 1000;

/** At the top of the background worker, or the desktop's Island: checks now, then daily while it runs. Returns a stop. */
export function startLicense(): () => void {
  const check = () =>
    void refreshLicense().catch((error: unknown) => console.warn("Pebble: the licence wasn't checked:", error));
  check();
  const timer = setInterval(check, RECHECK_POLL_MS);
  return () => clearInterval(timer);
}

const open = async (url: string) => {
  if (!url) throw new Error("Pebble Pro isn't set up in this build.");
  await host().openUrl(url);
};
export const openCheckout = () => open(CHECKOUT_URL);
export const openPortal = () => open(PORTAL_URL);
