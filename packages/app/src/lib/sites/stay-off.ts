import type { SiteRule } from "./types";

/**
 * Sites with nothing for Pebble to help write, or where help does harm, by
 * kind. Built from the kinds Grammarly's page config switches off (see
 * apps/extension/docs/grammarly-site-quirks.md), with the desktop app's
 * stay_out.rs where the two meet (password managers, code editors).
 * A host matches itself and its subdomains.
 */
const KINDS: { why: string; hosts: string[] }[] = [
  {
    why: "a typing test or an exam: help would spoil the test, or be cheating",
    hosts: [
      "monkeytype.com",
      "keybr.com",
      "typeracer.com",
      "10fastfingers.com",
      "typing.com",
      "keyboardingonline.com",
      "englishtest.duolingo.com",
      "writeandimprove.com",
    ],
  },
  {
    why: "a password manager: secrets, nothing to write",
    hosts: ["1password.com", "lastpass.com", "bitwarden.com", "dashlane.com", "keepersecurity.com", "nordpass.com"],
  },
  {
    why: "a code playground: code, not prose",
    hosts: ["codepen.io", "jsfiddle.net", "jsbin.com", "codesandbox.io", "stackblitz.com", "coderpad.io", "replit.com"],
  },
  {
    why: "an email or newsletter builder: template editors that break when written into",
    hosts: [
      "aweber.com",
      "sendy.co",
      "emailoctopus.com",
      "mynewsletterbuilder.com",
      "jangomail.com",
      "feedblitz.com",
      "easysendy.com",
    ],
  },
  {
    why: "an office suite or a drive with its own editor (Word on the web edits in a frame Pebble can't write to)",
    hosts: ["word.cloud.microsoft", "excel.cloud.microsoft", "powerpoint.cloud.microsoft", "drive.google.com"],
  },
];

/** Why Pebble stays off the page at `url`, if it does. */
export function stayOffReason(url: URL): string | null {
  const host = url.hostname;
  const kind = KINDS.find((k) => k.hosts.some((h) => host === h || host.endsWith(`.${h}`)));
  return kind?.why ?? null;
}

export const stayOff: SiteRule = {
  id: "stay-off",
  matches: (url) => stayOffReason(url) !== null,
  off: true,
};
