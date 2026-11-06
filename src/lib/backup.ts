/**
 * The settings that make Pebble yours: what a backup holds and what sync
 * carries. Never sign-ins, keys, the purchase or Composer history.
 * Names are the chrome.storage.local keys (WXT's "local:" items).
 */
export const PORTABLE_KEYS = [
  "personalWords",
  "styles",
  "defaultStyleId",
  "siteStyles",
  "snippets",
  "languages",
  "disabledSites",
  "theme",
  "candidatesEnabled",
  "rewritesEnabled",
  "writingMode",
  "autoSelectFirst",
  "closeRewritesAfter",
  "highlightChanges",
  "chargeKey",
  "chargeMs",
  "customHotkeys",
  "tipsEnabled",
] as const;

export type PortableKey = (typeof PORTABLE_KEYS)[number];

export interface BackupFile {
  app: "pebble";
  version: 1;
  exportedAt: string;
  data: Partial<Record<PortableKey, unknown>>;
}

/** A backup of `stored` (chrome.storage.local's contents): the portable settings only. */
export function makeBackup(stored: Record<string, unknown>, now = new Date()): BackupFile {
  const data: BackupFile["data"] = {};
  for (const k of PORTABLE_KEYS) if (k in stored) data[k] = stored[k];
  return { app: "pebble", version: 1, exportedAt: now.toISOString(), data };
}

/** Reads a backup file's text. Throws a sentence a person can act on. */
export function parseBackup(text: string): BackupFile {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Error("That file isn't a Pebble backup.");
  }
  const f = file as Partial<BackupFile> | null;
  if (!f || f.app !== "pebble" || typeof f.data !== "object" || !f.data) throw new Error("That file isn't a Pebble backup.");
  if (f.version !== 1) throw new Error("That backup is from a newer Pebble. Update Pebble, then try again.");
  const data: BackupFile["data"] = {};
  for (const k of PORTABLE_KEYS) if (k in f.data) data[k] = (f.data as Record<string, unknown>)[k];
  return { app: "pebble", version: 1, exportedAt: String(f.exportedAt ?? ""), data };
}

/** What a backup holds, in words: "42 words, 3 Styles, 2 Snippets". */
export function describeBackup(file: BackupFile): string {
  const n = (k: PortableKey) => (Array.isArray(file.data[k]) ? (file.data[k] as unknown[]).length : 0);
  const parts = [
    [n("personalWords"), "word", "words"],
    [n("styles"), "Style", "Styles"],
    [n("snippets"), "Snippet", "Snippets"],
  ] as const;
  const said = parts.filter(([c]) => c > 0).map(([c, one, many]) => `${c} ${c === 1 ? one : many}`);
  return said.length ? `${said.join(", ")} and your settings` : "Your settings";
}
