import { host } from "@/lib/host";
import { isKde, isLinux, isMac } from "@/lib/keys";

/**
 * Words that depend on where Pebble runs: the extension speaks of the
 * browser and its tabs, the desktop app of the computer, and the Mac,
 * Windows and Linux each of their own menu bar, clock and login.
 */
const desktop = () => host().kind === "desktop";

/** Where a key or a setting is kept: "this browser", "this computer". */
export const thisPlace = () => (desktop() ? "this computer" : "this browser");

/** The desktop's start-at-login choice, as each system names it. */
export const startAtLoginLabel = () => (isMac ? "Open at login" : isLinux ? "Start at login" : "Start with Windows");

/** While the ChatGPT sign-in waits on the page it opened. */
export const signInWaiting = () =>
  desktop()
    ? "Finish signing in in your browser, then come back here."
    : "Finish signing in on the tab that opened. It closes by itself.";

/** What Copy leaves as it was: the page in a browser, the writer's text in an app. */
export const copyLeaves = () => (desktop() ? "your text" : "the page");

/** Where a Style of its own belongs: a site in the browser, an app on the desktop. */
export const placeName = () => (desktop() ? "app" : "site");

/** The same, with its article: "an app", "a site". */
export const aPlace = () => (desktop() ? "an app" : "a site");

/** Where the desktop's icon is: "in the menu bar", "in the top bar", "by the clock". */
export const trayPlace = () =>
  isMac ? "in the menu bar" : isKde ? "in the panel's system tray" : isLinux ? "in the top bar" : "by the clock";

/** Where the desktop's icon is, and what it does. */
export const trayHint = () =>
  isMac
    ? "Pebble's icon sits in the menu bar at the top of the screen: it pauses Pebble, turns it off for one app and opens Settings."
    : isKde
      ? "Pebble's icon sits in the panel's system tray (under the arrow if it's hidden): it pauses Pebble, turns it off for one app and opens Settings."
      : isLinux
        ? // GNOME shows it where the system shows app icons (Ubuntu does); opening Pebble again opens Settings anywhere.
          "Pebble's icon sits in the top bar: it pauses Pebble, turns it off for one app and opens Settings. Opening Pebble again opens Settings too."
        : "Pebble's icon sits by the clock (under the arrow if it's hidden): it pauses Pebble, turns it off for one app and opens Settings.";

/** Which English "Automatic" follows. */
export const automaticEnglish = () =>
  desktop()
    ? "Whose grammar rules to follow. Automatic goes by your computer's language."
    : "Whose grammar rules to follow. Automatic goes by the site's language, then your browser's.";

/** How Pebble knows which language is being written, for the Languages page. */
export const followsLanguage = () =>
  desktop()
    ? "Pebble tells which of your languages you're writing in by the words themselves,"
    : "Pebble follows the language each site or box says it's in,";
