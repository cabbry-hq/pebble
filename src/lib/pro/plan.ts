/** The plan's terms, with no React or extension imports: safe in any context. */

/** One payment, no subscription. */
export const PRICE = "$4.99";

/** What the free version includes of each counted feature. */
export const FREE_LIMITS = { styles: 2, snippets: 3 } as const;

/** Features that need Pro, by what the upgrade sheet calls them. */
export type ProFeature = "styles" | "site-styles" | "snippets" | "languages" | "sync";
