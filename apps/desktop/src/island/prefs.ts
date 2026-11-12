import { styleChoice } from "@/components/island/use-island";
import { FREE_LIMITS } from "@/lib/pro/plan";
import * as settings from "@/lib/storage";
import { setChargeKey } from "~/native";
import type { DesktopPrefs, IslandStore } from "./store";

/**
 * Read every setting the desktop Island acts on into its store, and again
 * whenever one changes (here or in the Settings window). Tells Rust which key
 * Charges, or none while Rewrites are off. Returns a stop.
 */
export function watchPrefs(store: IslandStore): () => void {
  // Reads can finish out of order: only the newest one applies.
  let latest = 0;
  const sync = async () => {
    const mine = ++latest;
    const [
      [chargeKey, chargeMs, offIn, history, candidates, rewrites, highlightChanges, writingMode],
      [allStyles, defaultStyleId, appStyles, license, allSnippets],
    ] = await Promise.all([
      Promise.all([
        settings.chargeKey.getValue(),
        settings.chargeMs.getValue(),
        settings.disabledSites.getValue(),
        settings.instructionHistory.getValue(),
        settings.candidatesEnabled.getValue(),
        settings.rewritesEnabled.getValue(),
        settings.highlightChanges.getValue(),
        settings.writingMode.getValue(),
      ]),
      Promise.all([
        settings.styles.getValue(),
        settings.defaultStyleId.getValue(),
        settings.siteStyles.getValue(),
        settings.license.getValue(),
        settings.snippets.getValue(),
      ]),
    ]);
    if (mine !== latest) return;
    // Free: the first Styles and Snippets work, and one Style for every app; the rest wait for Pro.
    const paid = license.paid;
    const prefs: DesktopPrefs = {
      chargeKey,
      chargeMs,
      candidates,
      rewrites,
      highlightChanges,
      writingMode,
      offIn,
      appStyles: paid ? appStyles : {},
      defaultStyleId,
      snippets: paid ? allSnippets : allSnippets.slice(0, FREE_LIMITS.snippets),
    };
    store.set({
      prefs,
      styles: (paid ? allStyles : allStyles.slice(0, FREE_LIMITS.styles)).map(styleChoice),
      history,
    });
    void setChargeKey(rewrites ? chargeKey : null, offIn).catch(() => {});
  };
  void sync();
  const items = [
    settings.chargeKey,
    settings.chargeMs,
    settings.disabledSites,
    settings.instructionHistory,
    settings.candidatesEnabled,
    settings.rewritesEnabled,
    settings.highlightChanges,
    settings.writingMode,
    settings.styles,
    settings.defaultStyleId,
    settings.siteStyles,
    settings.license,
    settings.snippets,
  ] as const;
  const unwatch = items.map((item) => (item as { watch(cb: () => void): () => void }).watch(() => void sync()));
  return () => unwatch.forEach((stop) => stop());
}

/** The Style a Composer starts on in `app`: its own, else the default, else the first. */
export function homeStyle(store: IslandStore, app: string | undefined): string | undefined {
  const { prefs, styles } = store.get();
  const own = app ? prefs.appStyles[app] : undefined;
  return (styles.find((s) => s.id === own) ?? styles.find((s) => s.id === prefs.defaultStyleId) ?? styles[0])?.id;
}
