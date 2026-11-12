import { AnimatePresence, motion } from "motion/react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Loader } from "@/components/motion/loader";
import { TextCascade } from "@/components/motion/text-cascade";
import { SWAP, useShadowRootOf } from "../look";

/**
 * One pill for the whole Charge: it fills while the key is held (slow and
 * linear: the writer is deciding), then the moment it fires the fill dissolves,
 * the dot becomes the morph loader and the label cascades to "Rewriting"
 * (fast: the system is answering). The icon slot never moves, so the text
 * never jumps sideways; the shell simply springs to the new label's width.
 */
/** Shown in turn, every 5s, while a request takes a while. All fit the pill's fixed width. */
const WAITING = ["Rewriting", "Reading it", "Finding words", "Polishing", "Nearly there", "Still writing"];
const WAITING_STEP_MS = 5000;

export function ChargeView({ ms, working }: { ms: number; working: boolean }) {
  const [full, setFull] = useState(false);
  const [step, setStep] = useState(0);
  const icon = useRef<HTMLSpanElement>(null);
  const root = useShadowRootOf(icon);
  useLayoutEffect(() => {
    // Start from empty for one frame, then let the compositor run the fill.
    const id = requestAnimationFrame(() => setFull(true));
    return () => cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    if (!working) return;
    // Cycle through the messages once, then stay on the last.
    const id = window.setInterval(() => setStep((n) => Math.min(n + 1, WAITING.length - 1)), WAITING_STEP_MS);
    return () => window.clearInterval(id);
  }, [working]);
  return (
    // Fixed width: holding and waiting are the same pill, only the words change.
    <div className="relative flex h-10 w-[172px] items-center gap-2.5 pr-4 pl-3.5">
      {/* A rounded clip that opens left to right: the fill's leading edge stays a pill. */}
      <span
        aria-hidden
        className="charge-fill absolute inset-0 bg-primary/15 dark:bg-primary/30"
        style={{
          clipPath: `inset(0 ${full || working ? 0 : 100}% 0 0 round 999px)`,
          opacity: working ? 0 : 1,
          transitionDuration: working ? "0ms, 220ms" : full ? `${ms}ms, 0ms` : "0ms",
        }}
      />
      {/* While waiting: a soft blue band sweeps across the pill (transform only). */}
      {working && <span aria-hidden className="island-sheen" />}
      <span ref={icon} className="relative flex size-4 items-center justify-center text-primary">
        {/* Not initial={false}: that is inherited by the Loader inside and would stop
            its endless morph loop from ever starting when the pill opens already
            waiting (sent from the Composer). This presence also shields it from
            the Island's own initial={false}. */}
        <AnimatePresence mode="popLayout" root={root}>
          {working ? (
            <motion.span
              key="loader"
              className="flex"
              initial={{ opacity: 0, scale: 0.5 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={SWAP}
            >
              <Loader variant="morph" size={16} speed={0.6} label="Rewriting" className="text-primary" />
            </motion.span>
          ) : (
            <motion.span
              key="dot"
              aria-hidden
              className="size-2 rounded-full bg-primary"
              exit={{ opacity: 0, scale: 1.6, transition: SWAP }}
            />
          )}
        </AnimatePresence>
      </span>
      <TextCascade
        text={working ? WAITING[step] : "Keep holding"}
        className="relative text-[13px] font-medium tracking-[0.01em] text-foreground/85"
      />
    </div>
  );
}
