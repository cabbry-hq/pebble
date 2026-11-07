import { browser, storage } from "#imports";
import type { EnglishVariant } from "@/lib/marks/dialect";

export type Provider = "chatgpt" | "openrouter";
export type ReasoningEffort = "low" | "medium" | "high";
/** The held key that starts a Charge. `AltRight` is the right-hand Alt (AltGr) only. */
export type ChargeKey = "Alt" | "AltRight" | "Control";

export const DEFAULT_SYSTEM_PROMPT = `Fix grammar mistakes`;

/** "page" follows each site's own light or dark look (extension pages follow the system). */
export type ThemeSetting = "system" | "light" | "dark" | "page";

/** One setting for the popup, the settings page and the Island on every site. */
export const theme = storage.defineItem<ThemeSetting>("local:theme", {
  fallback: "system",
});

/** Spelling Candidates while typing. */
export const candidatesEnabled = storage.defineItem<boolean>("local:candidatesEnabled", {
  fallback: true,
});

/** Underline misspelled words in the text (Marks). */
export const marksEnabled = storage.defineItem<boolean>("local:marksEnabled", {
  fallback: true,
});

/** How a Mark is drawn: a solid line (the default), a wavy line, dots, or a tinted word. */
export type MarkStyle = "line" | "wavy" | "dots" | "tint";
export const MARK_STYLES: readonly MarkStyle[] = ["line", "wavy", "dots", "tint"];
export const markStyle = storage.defineItem<MarkStyle>("local:markStyle", {
  fallback: "line",
});

/** Which English the grammar rules follow; "auto" follows the page, then the browser. */
export const englishVariant = storage.defineItem<EnglishVariant>("local:englishVariant", {
  fallback: "auto",
});

/** Underline grammar slips too (English). */
export const grammarEnabled = storage.defineItem<boolean>("local:grammarEnabled", {
  fallback: true,
});

/**
 * Pebble's own grammar model on top of Harper (mixed-up words, verbs that
 * don't match their subject). Off until its tests on real mistakes are in.
 */
export const grammarModelEnabled = storage.defineItem<boolean>("local:grammarModelEnabled", {
  fallback: false,
});

/** AI Rewrites on a Charge (and the Composer). */
export const rewritesEnabled = storage.defineItem<boolean>("local:rewritesEnabled", {
  fallback: true,
});

/**
 * What applying a Rewrite does: replace the Target Text (default), insert the
 * Rewrite at the caret and keep the original, or copy it to the clipboard.
 */
export type WritingMode = "replace" | "insert" | "copy";
export const writingMode = storage.defineItem<WritingMode>("local:writingMode", {
  fallback: "replace",
});

/**
 * Candidates open with the first one already picked, so Enter takes it
 * (Tab moves on from there). Off: nothing is picked until Tab.
 */
export const autoSelectFirst = storage.defineItem<boolean>("local:autoSelectFirst", {
  fallback: false,
});

/**
 * The Writing modes after which the Rewrites close. Any mode not listed keeps
 * the list open, so another Rewrite can be swapped in for the one just applied.
 */
export const closeRewritesAfter = storage.defineItem<WritingMode[]>("local:closeRewritesAfter", {
  fallback: [],
});

/** Highlight the words each Rewrite changed, compared with the original text. */
export const highlightChanges = storage.defineItem<boolean>("local:highlightChanges", {
  fallback: true,
});

export const provider = storage.defineItem<Provider>("local:provider", {
  fallback: "chatgpt",
});

export const chatgptModel = storage.defineItem<string>("local:chatgptModel", {
  fallback: "gpt-6-luna",
});

export const chatgptEffort = storage.defineItem<ReasoningEffort>("local:chatgptEffort", {
  fallback: "medium",
});

export const openrouterModel = storage.defineItem<string | null>("local:openrouterModel", {
  fallback: null,
});

export const openrouterKey = storage.defineItem<string | null>("local:openrouterKey", {
  fallback: null,
});

export interface ChatgptCredentials {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  accountId: string;
  /** Epoch ms. */
  expiresAt?: number;
  email?: string;
}

export const chatgptCredentials = storage.defineItem<ChatgptCredentials | null>("local:chatgptCredentials", {
  fallback: null,
});

/** Before Styles: the one System Prompt. Read once, to seed the default Style. */
export const systemPrompt = storage.defineItem<string>("local:systemPrompt", {
  fallback: DEFAULT_SYSTEM_PROMPT,
});

export const chargeKey = storage.defineItem<ChargeKey>("local:chargeKey", {
  fallback: "Alt",
});

/** How long a Charge takes to fill, in ms. */
export const chargeMs = storage.defineItem<number>("local:chargeMs", {
  fallback: 1000,
});

/** Hostnames where the extension stays out of the way. */
export const disabledSites = storage.defineItem<string[]>("local:disabledSites", {
  fallback: [],
});

/** The Personal Word List. */
export const personalWords = storage.defineItem<string[]>("local:personalWords", {
  fallback: [],
});

/** The writer's rebound hotkeys (TanStack `CustomHotkeys`), keyed by app hotkey id. */
export const customHotkeys = storage.defineItem<Record<string, unknown>>("local:customHotkeys", { fallback: {} });

/** Recent Instructions, newest first, for ↑ in the Composer. */
export const instructionHistory = storage.defineItem<string[]>("local:instructionHistory", {
  fallback: [],
});

export const MAX_INSTRUCTION_HISTORY = 20;

// ---- Styles ---------------------------------------------------------------------

/** A named System Prompt. The default one is used unless the Composer or a site picks another. */
export interface Style {
  id: string;
  name: string;
  prompt: string;
}

export const DEFAULT_STYLE_ID = "default";

/**
 * Every Style, the default first. A System Prompt written before Styles
 * existed becomes the Default Style (migrateSystemPrompt, on update).
 */
export const styles = storage.defineItem<Style[]>("local:styles", {
  fallback: [{ id: DEFAULT_STYLE_ID, name: "Default", prompt: DEFAULT_SYSTEM_PROMPT }],
});

/** The Style used where no site has its own. */
export const defaultStyleId = storage.defineItem<string>("local:defaultStyleId", {
  fallback: DEFAULT_STYLE_ID,
});

/** Pro: a Style per site, by host name. */
export const siteStyles = storage.defineItem<Record<string, string>>("local:siteStyles", {
  fallback: {},
});

// ---- Snippets -------------------------------------------------------------------

/** Text saved under a short name: typing `;name` offers it as a Candidate. */
export interface Snippet {
  id: string;
  /** Letters only, lower case, without the `;`. */
  trigger: string;
  text: string;
}

export const snippets = storage.defineItem<Snippet[]>("local:snippets", { fallback: [] });

// ---- Languages ------------------------------------------------------------------

/** Pro: downloaded word packs in use alongside English, by language code. */
export const languages = storage.defineItem<string[]>("local:languages", { fallback: [] });

// ---- Pro ------------------------------------------------------------------------

export interface License {
  paid: boolean;
  /** Epoch ms. */
  paidAt?: number | null;
  email?: string | null;
  /** Epoch ms of the last answer from the payment service. */
  checkedAt?: number;
  /** Set by tests and store screenshots: the payment service is never asked. */
  source?: "test";
}

/** The writer's Pebble Pro purchase, as last confirmed. Kept so Pro works offline. */
export const license = storage.defineItem<License>("local:license", { fallback: { paid: false } });

/** Pro: settings, words, Styles and Snippets follow the writer to every Chrome they sign in to. */
export const syncEnabled = storage.defineItem<boolean>("local:syncEnabled", { fallback: false });

// ---- Tips -------------------------------------------------------------------------

/** Now and then, a short tip on a site about a feature that would help right there. */
export const tipsEnabled = storage.defineItem<boolean>("local:tipsEnabled", { fallback: true });

export interface TipLog {
  /** When each tip was last shown (epoch ms), by tip id. */
  shown: Record<string, number>;
  /** How many times each tip was turned down. */
  declined: Record<string, number>;
  /** Counters the triggers keep: rewrites applied per site, repeated text… */
  counts: Record<string, number>;
}

export const tipLog = storage.defineItem<TipLog>("local:tipLog", {
  fallback: { shown: {}, declined: {}, counts: {} },
});

/** A local item with a fallback, for modules that keep their own state. */
export const storageItem = <T>(key: `local:${string}`, fallback: T) => storage.defineItem<T>(key, { fallback });

/**
 * Background only, on update: someone who wrote their own System Prompt before
 * Styles existed keeps it, as the Default Style. Done once, in one place; a
 * storage `init` would run in every page's content script and could race a
 * real value (sync, a restore) with this one.
 */
export async function migrateSystemPrompt(): Promise<void> {
  const [had, prompt] = await Promise.all([
    browser.storage.local.get("styles").then((r) => r.styles != null),
    systemPrompt.getValue(),
  ]);
  if (had || prompt === DEFAULT_SYSTEM_PROMPT) return;
  await styles.setValue([{ id: DEFAULT_STYLE_ID, name: "Default", prompt }]);
}
