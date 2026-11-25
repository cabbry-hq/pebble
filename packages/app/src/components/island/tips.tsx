import { IconBookmark, IconLanguage, IconPalette, IconSlash, type Icon } from "@tabler/icons-react";
import { AnimatePresence } from "motion/react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { request } from "@/lib/messages";
import { FREE_LIMITS, isPro, type ProFeature } from "@/lib/pro";
import { sitePitch, siteOf } from "@/lib/site-kinds";
import { pageHost } from "@/lib/sites";
import * as settings from "@/lib/storage";
import {
  bump,
  keyOf,
  markDeclined,
  markShown,
  mayShow,
  packFor,
  repeatablePieces,
  siteStyleMoment,
  THRESHOLDS,
  type TipId,
} from "@/lib/tips";
import { raise } from "@/lib/top-layer";
import { LANGUAGES } from "@/lib/words/languages";
import { TipCard, UpgradeCard } from "./tip-card";

export { TipCard, UpgradeCard } from "./tip-card";

/**
 * Tips on the page: now and then, a short card about a feature that would
 * help right where the writer is. The rules for when are in `@/lib/tips`;
 * this is the page side: the signals, the quiet moment, and the card.
 */

export interface Tip {
  id: TipId;
  icon: Icon;
  title: string;
  /** What the writer typed, shown as one line above the body. */
  quote?: string;
  body: string;
  action: string;
  /** The action leads to a Pro feature the writer doesn't have yet. */
  pro?: boolean;
  /** That feature, which the upgrade sheet leads with. */
  feature: ProFeature;
  /** The action's name once Pro is there ("Unlock and save" becomes "Save as a Style"). */
  then: string;
  /** What the upgrade sheet leads with, when the Tip's own words say it better than the feature's. */
  pitch?: { title: string; body: string };
  /** The settings page the action opens. */
  path: string;
}

/** Something the writer just finished, which may make a Tip worth showing. */
export type TipSignal =
  | { kind: "rewrite-applied" }
  | { kind: "instruction"; text: string }
  | { kind: "flagged"; lang: string }
  | { kind: "field-left"; text: string };

/** Typing stops this long before a Tip may appear. */
const QUIET_MS = 1500;
/** A Tip waits this long for a quiet moment, then gives up until next time. */
const WAIT_MS = 30_000;

// Tips only on real pages, in the top frame: never on Pebble's own pages,
// never in a small iframe where the card would be cut off.
const here = () => window === window.top && !location.protocol.endsWith("-extension:");

// ---- The pending Tip --------------------------------------------------------------

let pending: Tip | null = null;
const listeners = new Set<() => void>();
const setPending = (tip: Tip | null) => {
  pending = tip;
  for (const l of listeners) l();
};
const subscribe = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

// ---- Signals ------------------------------------------------------------------------

// One at a time: each reads, counts and writes the log.
let queue: Promise<unknown> = Promise.resolve();

export function tipSignal(signal: TipSignal) {
  if (!here() || !worthCounting(signal)) return;
  queue = queue.then(() => consider(signal)).catch(() => {});
}

/**
 * Most signals can't lead anywhere (an English page, a site with no Tip, a
 * short note), and those never touch storage: signals arrive while the writer
 * types, on the same channel as the spelling lookups.
 */
function worthCounting(signal: TipSignal): boolean {
  switch (signal.kind) {
    case "rewrite-applied":
      return siteOf(pageHost()) !== null;
    case "instruction":
      return signal.text.trim().length > 0;
    case "flagged":
      return packFor(signal.lang) !== null;
    case "field-left":
      return repeatablePieces(signal.text).length > 0;
  }
}

async function consider(signal: TipSignal) {
  if (!(await settings.tipsEnabled.getValue())) return;
  let log = await settings.tipLog.getValue();
  const now = Date.now();
  const count = (key: string) => {
    const r = bump(log, key, now);
    log = r.log;
    return r.count;
  };
  let tip: Tip | null = null;

  if (signal.kind === "rewrite-applied") {
    const host = pageHost();
    count(`rw:${host}`);
    const moment = siteStyleMoment(log, host);
    if (moment && mayShow(log, "site-style", now)) {
      const siteStyles = await settings.siteStyles.getValue();
      const pitch = sitePitch(moment.here, moment.other);
      if (!siteStyles[host])
        tip = {
          id: "site-style",
          icon: IconPalette,
          ...pitch,
          action: "Pick a Style",
          pro: !(await isPro()),
          feature: "site-styles",
          then: "Pick a Style",
          pitch,
          // The Styles page sets the site up with a Style that suits its kind.
          path: `/styles?site=${encodeURIComponent(host)}&kind=${moment.here.kind}`,
        };
    }
  } else if (signal.kind === "instruction") {
    const text = signal.text.trim();
    if (
      text &&
      count(`in:${keyOf(text.toLowerCase())}`) >= THRESHOLDS.instruction &&
      mayShow(log, "instruction-style", now)
    ) {
      const styles = await settings.styles.getValue();
      const full = styles.length >= FREE_LIMITS.styles && !(await isPro());
      if (!styles.some((s) => s.prompt.trim().toLowerCase() === text.toLowerCase()))
        tip = {
          id: "instruction-style",
          icon: IconBookmark,
          title: "Keep this as a Style",
          quote: text,
          body: "You’ve asked for this a few times. As a Style it’s one Tab away in the Composer.",
          action: full ? "Unlock and save" : "Save as a Style",
          pro: full,
          feature: "styles",
          then: "Save as a Style",
          path: `/styles?prompt=${encodeURIComponent(text.slice(0, 2000))}`,
        };
    }
  } else if (signal.kind === "flagged") {
    const code = packFor(signal.lang);
    if (code && !(await settings.languages.getValue()).includes(code)) {
      const name = LANGUAGES.find((l) => l.code === code)!.name;
      if (count(`fl:${code}`) >= THRESHOLDS.flagged && mayShow(log, "language", now))
        tip = {
          id: "language",
          icon: IconLanguage,
          title: `Writing in ${name}?`,
          body: `Pebble checks spelling in English. Add ${name} and it suggests ${name} words as well.`,
          action: `Add ${name}`,
          pro: !(await isPro()),
          feature: "languages",
          then: `Add ${name}`,
          path: `/languages?lang=${code}`,
        };
    }
  } else {
    const often = repeatablePieces(signal.text).filter((p) => count(`rep:${keyOf(p)}`) >= THRESHOLDS.repeated);
    if (often.length && mayShow(log, "snippet", now)) {
      const saved = await settings.snippets.getValue();
      const text = often.find((p) => !saved.some((s) => s.text.includes(p)));
      const full = saved.length >= FREE_LIMITS.snippets && !(await isPro());
      if (text)
        tip = {
          id: "snippet",
          icon: IconSlash,
          title: "Save repeated text",
          quote: text,
          body: "You’ve typed this a few times. Save it as a Snippet, then type ;name to bring it back.",
          action: full ? "Unlock and save" : "Save as a Snippet",
          pro: full,
          feature: "snippets",
          then: "Save as a Snippet",
          path: `/snippets?text=${encodeURIComponent(text)}`,
        };
    }
  }

  await settings.tipLog.setValue(log);
  if (tip && !pending) setPending(tip);
}

// ---- Watching the page ----------------------------------------------------------------

let lastKeyAt = 0;

/** What each field held when it was last counted, so leaving it twice counts once. */
const counted = new WeakMap<Element, string>();

const textOf = (el: Element): string | null => {
  if (el instanceof HTMLTextAreaElement) return el.value;
  // Never a password, a card number or anything else that isn't plain text.
  if (el instanceof HTMLInputElement) return ["text", "email", "search", "url"].includes(el.type) ? el.value : null;
  if (el instanceof HTMLElement && el.isContentEditable && !el.parentElement?.isContentEditable) return el.innerText;
  return null;
};

function watchPage(): () => void {
  const onKey = () => {
    lastKeyAt = Date.now();
  };
  const onLeave = (e: FocusEvent) => {
    const el = e.target as Element;
    const text = textOf(el);
    if (text === null) return;
    // Emptied, as a chat box is once the message is sent: the next one counts afresh.
    if (!text.trim()) return void counted.delete(el);
    if (counted.get(el) === text) return;
    counted.set(el, text);
    tipSignal({ kind: "field-left", text });
  };
  document.addEventListener("keydown", onKey, true);
  document.addEventListener("focusout", onLeave, true);
  return () => {
    document.removeEventListener("keydown", onKey, true);
    document.removeEventListener("focusout", onLeave, true);
  };
}

// ---- The card -----------------------------------------------------------------------------

/**
 * Where a Tip appears: the page's bottom right corner, out of the way of the
 * text. It waits for a quiet moment (no typing, the Island closed) and never
 * takes focus.
 */
export function TipHost({ busy, enabled }: { busy: boolean; enabled: boolean }) {
  const waiting = useSyncExternalStore(subscribe, () => pending);
  const [tip, setTip] = useState<Tip | null>(null);
  /** A Pro Tip taken up: the upgrade sheet, where the Tip was. */
  const [upgrade, setUpgrade] = useState<Tip | null>(null);
  const isBusy = useEffectEvent(() => busy);

  // Pebble turned off on this site: nothing is counted and nothing shows.
  useEffect(() => {
    if (!enabled) {
      setPending(null);
      setTip(null);
      setUpgrade(null);
      return;
    }
    return here() ? watchPage() : undefined;
  }, [enabled]);

  // A Tip waits for typing to stop and the Island to close.
  useEffect(() => {
    if (!waiting || tip || upgrade) return;
    const since = Date.now();
    const id = window.setInterval(() => {
      if (Date.now() - since > WAIT_MS) return setPending(null);
      if (isBusy() || document.visibilityState !== "visible" || Date.now() - lastKeyAt < QUIET_MS) return;
      setPending(null);
      setTip(waiting);
      void settings.tipLog.getValue().then((log) => settings.tipLog.setValue(markShown(log, waiting.id, Date.now())));
    }, 300);
    return () => window.clearInterval(id);
  }, [waiting, tip, upgrade]);

  // The cards sit in a top-layer box of their own, so a box the host moved
  // into beside a Field (see placeHost) can't move or clip them. Raised again
  // with each Tip: the page may have taken the host out with its dialog since.
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => raise(layer.current), [tip, upgrade]);

  const close = (how: "taken" | "declined" | "off") => {
    if (!tip) return;
    const id = tip.id;
    setTip(null);
    if (how === "declined")
      void settings.tipLog.getValue().then((log) => settings.tipLog.setValue(markDeclined(log, id)));
    if (how === "off") void settings.tipsEnabled.setValue(false);
  };

  return (
    <div ref={layer} popover="manual" className="pebble-layer">
      <AnimatePresence>
        {tip && (
          <TipCard
            key={tip.id}
            tip={tip}
            onTake={() => {
              // Pro needed: what it costs and what else comes with it, here,
              // rather than a settings tab the writer didn't ask for.
              if (tip.pro) setUpgrade(tip);
              else void request("options:open", { path: tip.path });
              close("taken");
            }}
            onDecline={() => close("declined")}
            onTurnOff={() => close("off")}
          />
        )}
        {upgrade && (
          <UpgradeCard
            key="upgrade"
            tip={upgrade}
            onClose={() => setUpgrade(null)}
            onThen={() => {
              void request("options:open", { path: upgrade.path });
              setUpgrade(null);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
