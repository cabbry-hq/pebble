import { motion, useReducedMotion } from "motion/react";
import { useEffect, useEffectEvent, useRef } from "react";
import { ProBadge, UpgradeSheet } from "@/components/pro";
import { Button } from "@/components/ui/button";
import pebbleMark from "../../../public/icon/96.png?inline";
import type { Tip } from "./tips";

/** Left alone, a Tip goes away by itself after this long. */
const LINGER_MS = 25_000;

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
  const decline = useEffectEvent(onDecline);

  // Esc puts it away (without stopping the page from seeing Esc too), and so
  // does time, unless the pointer or focus is on it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && decline();
    document.addEventListener("keydown", onKey, true);
    const root = card.current?.getRootNode() as ShadowRoot | undefined;
    const timer = window.setInterval(() => {
      const el = card.current;
      if (!el || el.matches(":hover") || el.contains(root?.activeElement ?? null)) return;
      decline();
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
  const close = useEffectEvent(onClose);
  useEffect(() => {
    // Opened by a click on the Tip, so the sheet can take focus from it.
    card.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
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
