import { IconBookmark, IconLanguage, IconPalette, IconSlash, type Icon } from "@tabler/icons-react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ProBadge, UpgradeSheet } from "@/components/pro";
import { Button } from "@/components/ui/button";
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
import { LANGUAGES } from "@/lib/words/languages";
// Inlined: the page can't load the extension's own files, and a listed file would let any page detect Pebble.
import pebbleMark from "../../../public/icon/96.png?inline";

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
/** Left alone, a Tip goes away by itself after this long. */
const LINGER_MS = 25_000;

// Tips only on real pages, in the top frame: never on Pebble's own pages,
// never in a small iframe where the card would be cut off.
const here = () => window === window.top && location.protocol !== "chrome-extension:";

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
  const busyRef = useRef(busy);
  busyRef.current = busy;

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
      if (busyRef.current || document.visibilityState !== "visible" || Date.now() - lastKeyAt < QUIET_MS) return;
      setPending(null);
      setTip(waiting);
      void settings.tipLog.getValue().then((log) => settings.tipLog.setValue(markShown(log, waiting.id, Date.now())));
    }, 300);
    return () => window.clearInterval(id);
  }, [waiting, tip, upgrade]);

  const close = (how: "taken" | "declined" | "off") => {
    if (!tip) return;
    const id = tip.id;
    setTip(null);
    if (how === "declined")
      void settings.tipLog.getValue().then((log) => settings.tipLog.setValue(markDeclined(log, id)));
    if (how === "off") void settings.tipsEnabled.setValue(false);
  };

  return (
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
  );
}

export function TipCard({
  tip,
  onTake,
  onDecline,
  onTurnOff,
}: {
  tip: Tip;
  onTake: () => void;
  onDecline: () => void;
  onTurnOff: () => void;
}) {
  const reduce = useReducedMotion();
  const card = useRef<HTMLDivElement>(null);
  const declineRef = useRef(onDecline);
  declineRef.current = onDecline;

  // Esc puts it away (without stopping the page from seeing Esc too), and so
  // does time, unless the pointer or focus is on it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && declineRef.current();
    document.addEventListener("keydown", onKey, true);
    const root = card.current?.getRootNode() as ShadowRoot | undefined;
    const timer = window.setInterval(() => {
      const el = card.current;
      if (!el || el.matches(":hover") || el.contains(root?.activeElement ?? null)) return;
      declineRef.current();
    }, LINGER_MS);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      window.clearInterval(timer);
    };
  }, []);

  const TipIcon = tip.icon;
  return (
    <motion.div
      ref={card}
      role="complementary"
      aria-label="Pebble tip"
      data-tip={tip.id}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.98 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
      transition={{ duration: 0.28, ease: [0.23, 1, 0.32, 1] }}
      dir="ltr"
      className="pebble-tip fixed right-5 bottom-5 z-[2147483646] w-[360px] max-w-[calc(100vw-40px)] origin-bottom-right overflow-hidden rounded-2xl text-foreground"
      style={{ pointerEvents: "auto" }}
    >
      {/* One column: the title with its mark, then what was typed, why, and the choices. */}
      <div className="flex flex-col gap-2 p-4">
        <div className="flex items-center gap-2.5">
          <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/[0.1] text-primary dark:bg-primary/[0.18] dark:text-[oklch(0.8_0.11_256)]">
            <TipIcon className="size-4" stroke={1.75} />
          </span>
          <p className="min-w-0 text-[14px] leading-[1.25] font-semibold tracking-[-0.01em]">
            {tip.title}
            {/* In the line, so it follows the last word when the title wraps. */}
            {tip.pro && <ProBadge className="ml-2 align-[1px]" />}
          </p>
        </div>
        {tip.quote && (
          <p className="mt-0.5 line-clamp-2 border-l-2 border-primary/35 pl-2.5 text-[13px] font-medium text-pretty [overflow-wrap:anywhere] dark:border-[oklch(0.78_0.12_256)]/40">
            {clip(tip.quote)}
          </p>
        )}
        <p className="text-[13px] leading-[1.45] text-pretty text-muted-foreground">
          {tip.body.split(/(;name)/).map((part, i) =>
            part === ";name" ? (
              <kbd
                key={i}
                className="rounded-[4px] border border-border bg-foreground/[0.04] px-1 font-sans text-[12px] font-medium text-foreground"
              >
                ;name
              </kbd>
            ) : (
              part
            ),
          )}
        </p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1">
          <Button size="sm" className="rounded-lg" onClick={onTake}>
            {tip.action}
          </Button>
          {/* The two quiet choices wrap together, to the right. */}
          <div className="-mr-2 ml-auto flex items-center gap-1">
            <Button size="sm" variant="ghost" className="rounded-lg text-muted-foreground" onClick={onDecline}>
              Not now
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="rounded-lg px-2 whitespace-nowrap text-muted-foreground"
              onClick={onTurnOff}
            >
              Turn off tips
            </Button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

/**
 * The upgrade sheet on the page, grown out of the Tip's corner. Not modal: the
 * page stays usable, and Esc or the close button puts it away.
 */
export function UpgradeCard({ tip, onClose, onThen }: { tip: Tip; onClose: () => void; onThen: () => void }) {
  const reduce = useReducedMotion();
  const card = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    // Opened by a click on the Tip, so the sheet can take focus from it.
    card.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && closeRef.current();
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, []);
  return (
    <motion.div
      ref={card}
      tabIndex={-1}
      role="dialog"
      aria-label="Pebble Pro"
      data-upgrade={tip.feature}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.96 }}
      animate={reduce ? { opacity: 1 } : { opacity: 1, y: 0, scale: 1 }}
      exit={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.97 }}
      transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
      dir="ltr"
      className="pebble-tip fixed right-5 bottom-5 z-[2147483646] flex max-h-[calc(100vh-40px)] w-[400px] max-w-[calc(100vw-40px)] origin-bottom-right flex-col overflow-hidden rounded-2xl text-foreground outline-none"
      style={{ pointerEvents: "auto" }}
    >
      <UpgradeSheet
        feature={tip.feature}
        pitch={tip.pitch}
        mark={pebbleMark}
        onClose={onClose}
        then={{ label: tip.then, run: onThen }}
      />
    </motion.div>
  );
}

/** One line of what was typed, cut at a word rather than mid-word. */
function clip(text: string, max = 90): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max / 2 ? cut.slice(0, space) : cut).replace(/[\s,.;:]+$/, "")}…`;
}
