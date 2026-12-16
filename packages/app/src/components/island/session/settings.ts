import { quietly } from "@/lib/extension-context";
import { FREE_LIMITS } from "@/lib/pro/plan";
import { pageHost } from "@/lib/sites";
import * as settings from "@/lib/storage";
import { hide, islandState, setState, type IslandSession } from "./session";
import { patch, type IslandPrefs } from "./store";
import { styleChoice } from "./text";

/** Read every setting the Island acts on into its store, and again whenever one changes. Returns a stop. */
export function watchSettings(s: IslandSession): () => void {
  const host = pageHost();
  // Each change starts a read of every setting. Reads can finish out of order
  // (the first waits on storage items' init), so only the newest one applies.
  let latest = 0;
  const sync = async () => {
    latest += 1;
    const mine = latest;
    const [
      [
        chargeKey,
        chargeMs,
        sites,
        history,
        candidates,
        rewrites,
        highlightChanges,
        writingMode,
        autoSelect,
        closeAfter,
        marks,
        markStyle,
      ],
      [allStyles, defaultStyle, siteStyles, license, allSnippets, suggestDelay],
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
        settings.autoSelectFirst.getValue(),
        settings.closeRewritesAfter.getValue(),
        settings.marksEnabled.getValue(),
        settings.markStyle.getValue(),
      ]),
      Promise.all([
        settings.styles.getValue(),
        settings.defaultStyleId.getValue(),
        settings.siteStyles.getValue(),
        settings.license.getValue(),
        settings.snippets.getValue(),
        settings.suggestDelayMs.getValue(),
      ]),
    ]);
    if (mine !== latest) return;
    // Free: the first Styles and Snippets work; the rest wait for Pro.
    const paid = license.paid;
    const choices = (paid ? allStyles : allStyles.slice(0, FREE_LIMITS.styles)).map(styleChoice);
    const site = paid ? siteStyles[host] : undefined;
    s.homeStyle = (choices.find((c) => c.id === site) ?? choices.find((c) => c.id === defaultStyle) ?? choices[0])?.id;
    s.snippets = paid ? allSnippets : allSnippets.slice(0, FREE_LIMITS.snippets);
    s.suggestDelay = suggestDelay;
    const enabled = !sites.includes(host);
    const now = s.store.getState();
    // A list read again is a new array: keep the old one when nothing in it
    // changed, so the Island doesn't re-render for a setting it doesn't show.
    const prefs = {
      chargeKey,
      chargeMs,
      candidates,
      marks,
      markStyle,
      rewrites,
      writingMode,
      autoSelect,
      closeAfter,
      highlightChanges,
    };
    patch(s.store, {
      styles: sameStyles(now.styles, choices) ? now.styles : choices,
      prefs: samePrefs(now.prefs, prefs) ? now.prefs : prefs,
      enabled,
      history: sameList(now.history, history) ? now.history : history,
    });
    if (!candidates && islandState(s).kind === "candidates") setState(s, { kind: "hidden" });
    // Off here: nothing stays up (or keeps its keys), except the "Off on…" note.
    const kind = islandState(s).kind;
    if (!enabled && kind !== "hidden" && kind !== "message") hide(s);
  };
  void sync();
  const unwatch = [
    settings.chargeKey.watch(sync),
    settings.chargeMs.watch(sync),
    settings.disabledSites.watch(sync),
    settings.instructionHistory.watch(sync),
    settings.candidatesEnabled.watch(sync),
    settings.rewritesEnabled.watch(sync),
    settings.highlightChanges.watch(sync),
    settings.writingMode.watch(sync),
    settings.autoSelectFirst.watch(sync),
    settings.closeRewritesAfter.watch(sync),
    settings.marksEnabled.watch(sync),
    settings.markStyle.watch(sync),
    settings.styles.watch(sync),
    settings.defaultStyleId.watch(sync),
    settings.siteStyles.watch(sync),
    settings.license.watch(sync),
    settings.snippets.watch(sync),
    settings.suggestDelayMs.watch(sync),
  ];
  return () => unwatch.forEach((u) => quietly(u));
}

const sameList = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

const sameStyles = (a: readonly { id: string; name: string }[], b: readonly { id: string; name: string }[]) =>
  a.length === b.length && a.every((x, i) => x.id === b[i].id && x.name === b[i].name);

const samePrefs = (a: IslandPrefs, b: IslandPrefs) =>
  (Object.keys(b) as (keyof IslandPrefs)[]).every((key) =>
    key === "closeAfter" ? sameList(a.closeAfter, b.closeAfter) : a[key] === b[key],
  );
