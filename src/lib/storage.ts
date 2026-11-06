import { storage } from "#imports";

export type Provider = "chatgpt" | "openrouter";
export type ReasoningEffort = "low" | "medium" | "high";
/** The held key that starts a Charge. `AltRight` is the right-hand Alt (AltGr) only. */
export type ChargeKey = "Alt" | "AltRight" | "Control";

export const DEFAULT_SYSTEM_PROMPT = `You help the writer say what they mean.
Rewrite their text: fix spelling, grammar and punctuation, and make it easy to read.
Keep their meaning, their voice, their language and their formatting (line breaks, lists, emoji).
Never add facts, greetings, sign-offs or commentary.
When more than one rewrite makes sense, make them different from each other:
first the smallest change that fixes every mistake, then a clearer, smoother version,
then a more polished one. When the text is short or only one fix makes sense, give just one.`;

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

export const chatgptCredentials = storage.defineItem<ChatgptCredentials | null>(
  "local:chatgptCredentials",
  { fallback: null },
);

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
export const customHotkeys = storage.defineItem<Record<string, unknown>>(
  "local:customHotkeys",
  { fallback: {} },
);

/** Recent Instructions, newest first, for ↑ in the Composer. */
export const instructionHistory = storage.defineItem<string[]>("local:instructionHistory", {
  fallback: [],
});

export const MAX_INSTRUCTION_HISTORY = 20;
