import { styleChoice } from "@/components/island/use-island";
import { FREE_LIMITS } from "@/lib/pro/plan";
import * as settings from "@/lib/storage";
import { setChargeKey } from "~/native";
import type { DesktopPrefs, IslandStore } from "./store";
import { desktopOn, pausedUntil } from "./switch";

/**
 * Read every setting the desktop Island acts on into its store, and again
 * whenever one changes (here or in the Settings window). Tells Rust which key
 * Charges, or none while Rewrites are off. `stopped` hears Pebble go off or
 * pause (from the tray). Returns a stop.
 */
export function watchPrefs(store: IslandStore, stopped: () => void): () => void {
  // Reads can finish out of order: only the newest one applies.
  let latest = 0;
  // A pause ends by itself: read again then.
  let resume: ReturnType<typeof setTimeout> | undefined;
  const sync = async () => {
    const mine = ++latest;
    const [
      [chargeKey, chargeMs, offIn, history, candidates, rewrites, highlightChanges, writingMode, suggestDelay],
      [allStyles, defaultStyleId, appStyles, license, allSnippets, on, paused, marks, markStyle, autoSelect],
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
        settings.suggestDelayMs.getValue(),
      ]),
      Promise.all([
        settings.styles.getValue(),
        settings.defaultStyleId.getValue(),
        settings.siteStyles.getValue(),
        settings.license.getValue(),
        settings.snippets.getValue(),
        desktopOn.getValue(),
        pausedUntil.getValue(),
        settings.marksEnabled.getValue(),
        settings.markStyle.getValue(),
        settings.autoSelectFirst.getValue(),
      ]),
    ]);
    if (mine !== latest) return;
    const now = Date.now();
    clearTimeout(resume);
    if (paused > now) resume = setTimeout(() => void sync(), paused - now + 50);
    const active = on && paused <= now;
    // Turned off or paused: whatever the Island shows goes too.
    const was = store.get().prefs;
    if (!active && (was.candidates || was.rewrites || was.marks)) stopped();
    // Free: the first Styles and Snippets work, and one Style for every app; the rest wait for Pro.
    const paid = license.paid;
    const prefs: DesktopPrefs = {
      on,
      pausedUntil: paused > now ? paused : 0,
      paid,
      chargeKey,
      chargeMs,
      candidates: active && candidates,
      rewrites: active && rewrites,
      marks: active && marks,
      markStyle,
      highlightChanges,
      writingMode,
      autoSelect,
      suggestDelay,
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
    void setChargeKey(prefs.rewrites ? chargeKey : null, offIn).catch(() => {});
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
    desktopOn,
    pausedUntil,
    settings.marksEnabled,
    settings.markStyle,
    settings.autoSelectFirst,
    settings.suggestDelayMs,
  ] as const;
  const unwatch = items.map((item) => (item as { watch(cb: () => void): () => void }).watch(() => void sync()));
  return () => {
    clearTimeout(resume);
    unwatch.forEach((stop) => stop());
  };
}

/** The Style a Composer starts on in `app`: its own, else the default, else the first. */
export function homeStyle(store: IslandStore, app: string | undefined): string | undefined {
  const { prefs, styles } = store.get();
  const own = app ? prefs.appStyles[app] : undefined;
  return (styles.find((s) => s.id === own) ?? styles.find((s) => s.id === prefs.defaultStyleId) ?? styles[0])?.id;
}

/** Call `recheck` whenever what counts as a mistake changes. Returns a stop. */
export function watchMarkRules(recheck: () => void): () => void {
  const stops = [
    settings.grammarEnabled.watch(recheck),
    settings.englishVariant.watch(recheck),
    settings.languages.watch(recheck),
    settings.license.watch(recheck),
    settings.personalWords.watch(recheck),
  ];
  return () => stops.forEach((stop) => stop());
}
