import { host } from "@/lib/host";
import type { EnglishVariant } from "@/lib/marks/dialect";
import { defineItem } from "@/lib/stored-item";

export type Provider = "chatgpt" | "openrouter";
export type ReasoningEffort = "low" | "medium" | "high";
/** The held key that starts a Charge. `AltRight` is the right-hand Alt (AltGr) only. */
export type ChargeKey = "Alt" | "AltRight" | "Control";

export const DEFAULT_SYSTEM_PROMPT = `Fix spelling, grammar and punctuation. Keep my wording and tone, and change only what is wrong.`;

/** "page" follows each site's own light or dark look (extension pages follow the system). */
export type ThemeSetting = "system" | "light" | "dark" | "page";

/** One setting for the popup, the settings page and the Island on every site. */
export const theme = defineItem<ThemeSetting>("local:theme", {
  fallback: "system",
});

/** Spelling Candidates while typing. */
export const candidatesEnabled = defineItem<boolean>("local:candidatesEnabled", {
  fallback: true,
});

/** Underline misspelled words in the text (Marks). */
export const marksEnabled = defineItem<boolean>("local:marksEnabled", {
  fallback: true,
});

/** How a Mark is drawn: a solid line (the default), a wavy line, dots, or a tinted word. */
export type MarkStyle = "line" | "wavy" | "dots" | "tint";
export const MARK_STYLES: readonly MarkStyle[] = ["line", "wavy", "dots", "tint"];
export const markStyle = defineItem<MarkStyle>("local:markStyle", {
  fallback: "line",
});

/** Which English the grammar rules follow; "auto" follows the page, then the browser. */
export const englishVariant = defineItem<EnglishVariant>("local:englishVariant", {
  fallback: "auto",
});

/** Underline grammar slips too (English only, by Harper's rules). */
export const grammarEnabled = defineItem<boolean>("local:grammarEnabled", {
  fallback: true,
});

/** AI Rewrites on a Charge (and the Composer). */
export const rewritesEnabled = defineItem<boolean>("local:rewritesEnabled", {
  fallback: true,
});

/**
 * What applying a Rewrite does: replace the Target Text (default), insert the
 * Rewrite at the caret and keep the original, or copy it to the clipboard.
 */
export type WritingMode = "replace" | "insert" | "copy";
export const writingMode = defineItem<WritingMode>("local:writingMode", {
  fallback: "replace",
});

/**
 * Candidates open with the first one already picked, so Enter takes it
 * (Tab moves on from there). Off: nothing is picked until Tab.
 */
export const autoSelectFirst = defineItem<boolean>("local:autoSelectFirst", {
  fallback: false,
});

/**
 * How long typing pauses before Candidates first show for a word, in ms, so
 * the Island doesn't flash up for every half-typed prefix. Once they show,
 * they follow every keystroke. 0 shows them at once.
 */
export const suggestDelayMs = defineItem<number>("local:suggestDelayMs", {
  fallback: 280,
});
/** The range the slider in Settings offers. */
export const SUGGEST_DELAY_MAX_MS = 1500;

/**
 * The Writing modes after which the Rewrites close. Any mode not listed keeps
 * the list open, so another Rewrite can be swapped in for the one just applied.
 */
export const closeRewritesAfter = defineItem<WritingMode[]>("local:closeRewritesAfter", {
  fallback: [],
});

/** Highlight the words each Rewrite changed, compared with the original text. */
export const highlightChanges = defineItem<boolean>("local:highlightChanges", {
  fallback: true,
});

export const provider = defineItem<Provider>("local:provider", {
  fallback: "chatgpt",
});

export const chatgptModel = defineItem<string>("local:chatgptModel", {
  fallback: "gpt-6-luna",
});

export const chatgptEffort = defineItem<ReasoningEffort>("local:chatgptEffort", {
  fallback: "medium",
});

export const DEFAULT_OPENROUTER_MODEL = "openai/gpt-6-luna";

export const openrouterModel = defineItem<string | null>("local:openrouterModel", {
  fallback: DEFAULT_OPENROUTER_MODEL,
});

/**
 * The reasoning effort sent to OpenRouter, one of the model's own (see
 * ModelOption.efforts): "none" turns reasoning off, "minimal" through "max" go up.
 */
export const openrouterEffort = defineItem<string>("local:openrouterEffort", {
  fallback: "low",
});

export const openrouterKey = defineItem<string | null>("local:openrouterKey", {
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

export const chatgptCredentials = defineItem<ChatgptCredentials | null>("local:chatgptCredentials", {
  fallback: null,
});

/** Before Styles: the one System Prompt. Read once, to seed the default Style. */
export const systemPrompt = defineItem<string>("local:systemPrompt", {
  fallback: DEFAULT_SYSTEM_PROMPT,
});

export const chargeKey = defineItem<ChargeKey>("local:chargeKey", {
  fallback: "Alt",
});

/** How long a Charge takes to fill, in ms. */
export const chargeMs = defineItem<number>("local:chargeMs", {
  fallback: 1000,
});

/** Hostnames where the extension stays out of the way (on desktop, apps by file). */
export const disabledSites = defineItem<string[]>("local:disabledSites", {
  fallback: [],
});

/** Desktop, where `disabledSites` holds apps by file ("notepad.exe"): what people call each one. */
export const appNames = defineItem<Record<string, string>>("local:appNames", {
  fallback: {},
});

/** The Personal Word List. */
export const personalWords = defineItem<string[]>("local:personalWords", {
  fallback: [],
});

/** The writer's rebound hotkeys (TanStack `CustomHotkeys`), keyed by app hotkey id. */
export const customHotkeys = defineItem<Record<string, unknown>>("local:customHotkeys", { fallback: {} });

/** Recent Instructions, newest first, for ↑ in the Composer. */
export const instructionHistory = defineItem<string[]>("local:instructionHistory", {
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
export const styles = defineItem<Style[]>("local:styles", {
  fallback: [{ id: DEFAULT_STYLE_ID, name: "Default", prompt: DEFAULT_SYSTEM_PROMPT }],
});

/** The Style used where no site has its own. */
export const defaultStyleId = defineItem<string>("local:defaultStyleId", {
  fallback: DEFAULT_STYLE_ID,
});

/** Pro: a Style per site, by host name. */
export const siteStyles = defineItem<Record<string, string>>("local:siteStyles", {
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

export const snippets = defineItem<Snippet[]>("local:snippets", { fallback: [] });

// ---- Languages ------------------------------------------------------------------

/** Pro: downloaded word packs in use alongside English, by language code. */
export const languages = defineItem<string[]>("local:languages", { fallback: [] });

// ---- Pro ------------------------------------------------------------------------

export interface License {
  paid: boolean;
  /** The license key from Polar's email, kept to check it again now and then. */
  key?: string;
  /** This browser's place on the key, when the key limits how many browsers it unlocks. */
  activationId?: string | null;
  /** The key as Polar shows it, mostly hidden ("****-4F2A"). */
  displayKey?: string;
  /** Epoch ms of the last answer from Polar. */
  checkedAt?: number;
  /** Set by tests and store screenshots: the payment service is never asked. */
  source?: "test";
}

/** The writer's Pebble Pro purchase, as last confirmed. Kept so Pro works offline. */
export const license = defineItem<License>("local:license", { fallback: { paid: false } });

/** Pro: words, Styles, Snippets and settings follow the writer's Pro key to Chrome, Firefox and the desktop app (lib/sync). */
export const syncEnabled = defineItem<boolean>("local:syncEnabled", { fallback: false });

// ---- Tips -------------------------------------------------------------------------

/** Now and then, a short tip on a site about a feature that would help right there. */
export const tipsEnabled = defineItem<boolean>("local:tipsEnabled", { fallback: true });

export interface TipLog {
  /** When each tip was last shown (epoch ms), by tip id. */
  shown: Record<string, number>;
  /** How many times each tip was turned down. */
  declined: Record<string, number>;
  /** Counters the triggers keep: rewrites applied per site, repeated text… */
  counts: Record<string, number>;
}

export const tipLog = defineItem<TipLog>("local:tipLog", {
  fallback: { shown: {}, declined: {}, counts: {} },
});

/** A local item with a fallback, for modules that keep their own state. */
export const storageItem = <T>(key: `local:${string}`, fallback: T) => defineItem<T>(key, { fallback });

/**
 * Background only, on update: someone who wrote their own System Prompt before
 * Styles existed keeps it, as the Default Style. Done once, in one place; a
 * storage `init` would run in every page's content script and could race a
 * real value (sync, a restore) with this one.
 */
export async function migrateSystemPrompt(): Promise<void> {
  const [had, prompt] = await Promise.all([
    host()
      .storage.get(["styles"])
      .then((r) => r.styles != null),
    systemPrompt.getValue(),
  ]);
  if (had || prompt === DEFAULT_SYSTEM_PROMPT) return;
  await styles.setValue([{ id: DEFAULT_STYLE_ID, name: "Default", prompt }]);
}
