import type { TipLog } from "@/lib/storage";
import { LANGUAGES } from "@/lib/words/languages";

/**
 * When a Tip may appear. Pure, so the timing is tested without a page.
 *
 * A Tip is a short card about a feature that would help right where the
 * writer is. They are rare on purpose: none in the first day, at most one
 * every few days, each one once. A Tip turned down may come back one more
 * time, much later; one that was taken up never does.
 */

export type TipId = "site-style" | "snippet" | "language" | "instruction-style";

const DAY = 86_400_000;
/** None in the writer's first day with Pebble. */
export const GRACE_MS = 1 * DAY;
/** Between any two Tips. */
export const COOLDOWN_MS = 3 * DAY;
/** A Tip turned down once may return after this long. */
export const AGAIN_AFTER_MS = 14 * DAY;
/** The counters kept, at most; the oldest go first. */
const MAX_COUNTS = 400;
/** Where the first signal's time is kept, among the counters. */
export const START = "_start";

/** How many times each trigger has to happen before its Tip is offered. */
export const THRESHOLDS = {
  /** Rewrites applied on one chat or work site. */
  rewrites: 2,
  /** The same text typed and left in a field. */
  repeated: 3,
  /** Misspelt-looking words on a page in another language. */
  flagged: 4,
  /** The same Composer instruction. */
  instruction: 3,
} as const;

export function mayShow(log: TipLog, id: TipId, now: number): boolean {
  const start = log.counts[START];
  if (start === undefined || now - start < GRACE_MS) return false;
  const last = Math.max(0, ...Object.values(log.shown));
  if (now - last < COOLDOWN_MS) return false;
  const shownAt = log.shown[id];
  if (shownAt === undefined) return true;
  return (log.declined[id] ?? 0) === 1 && now - shownAt >= AGAIN_AFTER_MS;
}

/** Adds one to a counter, starting the clock on the first call. */
export function bump(log: TipLog, key: string, now: number): { log: TipLog; count: number } {
  const counts = { ...log.counts };
  counts[START] ??= now;
  const count = (counts[key] ?? 0) + 1;
  // Re-inserted so the most recently used counters are the ones kept.
  delete counts[key];
  counts[key] = count;
  const keys = Object.keys(counts).filter((k) => k !== START);
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_COUNTS))) delete counts[k];
  return { log: { ...log, counts }, count };
}

export const markShown = (log: TipLog, id: TipId, now: number): TipLog => ({
  ...log,
  shown: { ...log.shown, [id]: now },
});

export const markDeclined = (log: TipLog, id: TipId): TipLog => ({
  ...log,
  declined: { ...log.declined, [id]: (log.declined[id] ?? 0) + 1 },
});

/** Sites where a different voice is likely, by the name writers know them by. */
const CHAT_SITES: [suffix: string, name: string][] = [
  ["slack.com", "Slack"],
  ["discord.com", "Discord"],
  ["teams.microsoft.com", "Teams"],
  ["teams.live.com", "Teams"],
  ["linkedin.com", "LinkedIn"],
  ["mail.google.com", "Gmail"],
  ["outlook.live.com", "Outlook"],
  ["outlook.office.com", "Outlook"],
  ["web.whatsapp.com", "WhatsApp"],
  ["web.telegram.org", "Telegram"],
  ["x.com", "X"],
  ["reddit.com", "Reddit"],
  ["github.com", "GitHub"],
];

export function chatSite(host: string): string | null {
  for (const [suffix, name] of CHAT_SITES) if (host === suffix || host.endsWith(`.${suffix}`)) return name;
  return null;
}

const EMAIL = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi;

/**
 * What in a field's text might be worth a Snippet: email addresses, and whole
 * lines long enough to be tiresome to type (a sign-off, a stock answer).
 */
export function repeatablePieces(text: string): string[] {
  if (text.length > 20_000) return [];
  const found = new Set<string>();
  for (const m of text.match(EMAIL) ?? []) found.add(m.toLowerCase());
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/\s+/g, " ");
    if (line.length >= 30 && line.length <= 280 && line.split(" ").length >= 4) found.add(line);
  }
  return [...found].slice(0, 20);
}

/** The added language for a page's `lang`, or null for English and languages Pebble has no pack for. */
export function packFor(lang: string | undefined): string | null {
  const l = (lang ?? "").toLowerCase().replace("_", "-");
  if (!l || l.startsWith("en")) return null;
  const code = l.startsWith("pt-br") ? "pt_br" : l.startsWith("nb") || l.startsWith("nn") ? "no" : l.split("-")[0];
  return LANGUAGES.some((x) => x.code === code) ? code : null;
}

/** A short, stable key for text, so counters don't keep what was typed. */
export function keyOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}
