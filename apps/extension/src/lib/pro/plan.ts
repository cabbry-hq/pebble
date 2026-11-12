/** The plan's terms, with no React or extension imports: safe in any context. */

/** One payment, no subscription. */
export const PRICE = "$4.99";

/** Pro in one line, the same wherever it's offered. */
export const PRO_PITCH = "A Style per site, 18 more languages and sync.";

/** What the free version includes of each counted feature. */
export const FREE_LIMITS = { styles: 2, snippets: 3 } as const;

/** Features that need Pro, by what the upgrade sheet calls them. */
export type ProFeature = "styles" | "site-styles" | "snippets" | "languages" | "sync";
