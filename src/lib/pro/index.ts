import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";

/** One payment, no subscription. */
export const PRICE = "$4.99";

/** What the free version includes of each counted feature. */
export const FREE_LIMITS = { styles: 2, snippets: 3 } as const;

/** Features that need Pro, by what the upgrade sheet calls them. */
export type ProFeature = "styles" | "site-styles" | "snippets" | "languages" | "sync";

/** True once Pro is bought. `undefined` until storage answers. */
export function usePro(): boolean | undefined {
  const [license] = useStored(settings.license);
  return license?.paid;
}

export async function isPro(): Promise<boolean> {
  return (await settings.license.getValue()).paid;
}
