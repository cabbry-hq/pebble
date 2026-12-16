import { TRIGGER } from "@/lib/snippets";
import type { Style } from "@/lib/storage";
import { fitStyleName } from "@/lib/style-name";
import { LANGUAGES } from "@/lib/words/languages";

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
  "marksEnabled",
  "grammarEnabled",
  "markStyle",
  "englishVariant",
  "rewritesEnabled",
  "writingMode",
  "autoSelectFirst",
  "suggestDelayMs",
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
  if (!f || f.app !== "pebble" || typeof f.data !== "object" || !f.data)
    throw new Error("That file isn't a Pebble backup.");
  if (f.version !== 1) throw new Error("That backup is from a newer Pebble. Update Pebble, then try again.");
  // The file is untrusted JSON cast to the type: String() still turns a stray number into text.
  // oxlint-disable-next-line typescript/no-unnecessary-type-conversion
  return { app: "pebble", version: 1, exportedAt: String(f.exportedAt ?? ""), data: clean(f.data) };
}

const str = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const strings = (v: unknown, max: number, count: number): v is string[] =>
  Array.isArray(v) && v.length <= count && v.every((x) => str(x, max));
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const unique = (ids: string[]) => new Set(ids).size === ids.length;
const CODES = new Set(LANGUAGES.map((l) => l.code));

/** Whether a value has the shape its setting needs; anything else is left out, never stored. */
const VALID: Record<PortableKey, (v: unknown) => boolean> = {
  personalWords: (v) => strings(v, 64, 50_000),
  styles: (v) =>
    Array.isArray(v) &&
    v.length > 0 &&
    v.length <= 200 &&
    v.every((s) => record(s) && str(s.id, 64) && str(s.name, 1000) && str(s.prompt, 8000)) &&
    unique(v.map((s) => s.id)),
  defaultStyleId: (v) => str(v, 64),
  siteStyles: (v) => record(v) && Object.entries(v).every(([host, id]) => host.length <= 253 && str(id, 64)),
  snippets: (v) =>
    Array.isArray(v) &&
    v.length <= 1000 &&
    v.every(
      (s) =>
        record(s) && str(s.id, 64) && typeof s.trigger === "string" && TRIGGER.test(s.trigger) && str(s.text, 10_000),
    ) &&
    unique(v.map((s) => s.id)),
  languages: (v) => Array.isArray(v) && v.length <= LANGUAGES.length && v.every((c) => CODES.has(c)),
  disabledSites: (v) => strings(v, 253, 10_000),
  theme: (v) => v === "system" || v === "light" || v === "dark" || v === "page",
  candidatesEnabled: (v) => typeof v === "boolean",
  marksEnabled: (v) => typeof v === "boolean",
  grammarEnabled: (v) => typeof v === "boolean",
  englishVariant: (v) => v === "auto" || v === "us" || v === "gb" || v === "au" || v === "ca" || v === "in",
  markStyle: (v) => v === "line" || v === "wavy" || v === "dots" || v === "tint",
  rewritesEnabled: (v) => typeof v === "boolean",
  writingMode: (v) => v === "replace" || v === "insert" || v === "copy",
  autoSelectFirst: (v) => typeof v === "boolean",
  suggestDelayMs: (v) => typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 1500,
  closeRewritesAfter: (v) => Array.isArray(v) && v.every((m) => m === "replace" || m === "insert" || m === "copy"),
  highlightChanges: (v) => typeof v === "boolean",
  chargeKey: (v) => v === "Alt" || v === "AltRight" || v === "Control",
  chargeMs: (v) => typeof v === "number" && Number.isFinite(v) && v >= 100 && v <= 5000,
  customHotkeys: (v) => record(v) && JSON.stringify(v).length <= 4000,
  tipsEnabled: (v) => typeof v === "boolean",
};

/**
 * The portable settings in `data` that have the right shape. A backup file or
 * another device's sync can hold anything; only these reach storage.
 */
export function clean(data: Record<string, unknown>): BackupFile["data"] {
  const out: BackupFile["data"] = {};
  for (const k of PORTABLE_KEYS) if (k in data && VALID[k](data[k])) out[k] = data[k];
  // A long name is shortened rather than costing every Style its place.
  if (out.styles) out.styles = (out.styles as Style[]).map((s) => ({ ...s, name: fitStyleName(s.name) }));
  return out;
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
