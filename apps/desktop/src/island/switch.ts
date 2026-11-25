import { defineItem } from "@/lib/stored-item";

/** Pebble's own switch, in the tray menu. Off: no Candidates and no Charges, in any app. */
export const desktopOn = defineItem<boolean>("local:desktopOn", { fallback: true });

/** Paused from the tray until this moment (epoch ms); 0 when it isn't. */
export const pausedUntil = defineItem<number>("local:pausedUntil", { fallback: 0 });

/** How long the tray's Pause lasts. */
export const PAUSE_MS = 60 * 60 * 1000;
