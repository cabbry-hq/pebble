import { motion, PresenceContext, useReducedMotion } from "motion/react";
import { type ReactNode } from "react";
import { KeyCaps } from "@/lib/keys";
import { EASE_OUT } from "../look";

export function LearnView({ word, learned, onLearn }: { word: string; learned: boolean; onLearn: () => void }) {
  // A very long word is cut in the middle of the pill; it is right there in the field.
  const pill = "flex h-10 max-w-[min(420px,calc(100vw-32px))] items-center gap-2 text-[14px] whitespace-nowrap";
  if (learned) {
    return (
      // No button on this side, so the padding is even: the check sits as far from its end as the word from its own.
      <div role="status" className={`${pill} px-3`}>
        {/*
         * Out of the Slot's presence: AnimatePresence's initial={false} would
         * otherwise hold every motion mounted in the Slot at its end state.
         */}
        <PresenceContext.Provider value={null}>
          <LearnedCheck />
        </PresenceContext.Provider>
        <span className="sr-only">Learned</span>
        <span className="min-w-0 truncate font-medium">{word}</span>
      </div>
    );
  }
  return (
    <div className={`${pill} pr-1.5 pl-3.5`}>
      <span className="flex min-w-0">
        <span className="me-1 shrink-0">Learn</span>
        <span className="truncate font-semibold">{word}</span>
        <span className="shrink-0">?</span>
      </span>
      <button
        type="button"
        onClick={onLearn}
        className="flex h-7 shrink-0 items-center gap-1.5 rounded-[12px] bg-primary px-2.5 text-[13px] font-medium text-primary-foreground"
      >
        Learn
        <KeyCaps
          hotkey="Enter"
          capClassName="border-primary-foreground/25 border-b-primary-foreground/40 bg-primary-foreground/15 text-primary-foreground shadow-none dark:border-primary-foreground/25 dark:bg-primary-foreground/15 dark:text-primary-foreground"
        />
      </button>
    </div>
  );
}

/** The disc pops in on a light spring; the check draws on as it lands. */
const POP = { type: "spring", visualDuration: 0.3, bounce: 0.3 } as const;

/**
 * Tabler's circle-check (the disc of IconCircleCheckFilled, its check as a
 * stroke so it can draw on), cropped to the disc so the padding measures true.
 * Reduced motion shows it already drawn.
 */
function LearnedCheck() {
  const still = useReducedMotion() ?? false;
  return (
    <motion.span
      aria-hidden
      className="flex size-4 shrink-0"
      initial={still ? false : { opacity: 0, scale: 0.5 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ scale: POP, opacity: { duration: 0.1, ease: EASE_OUT } }}
    >
      <svg viewBox="2 2 20 20" className="size-full">
        <circle cx="12" cy="12" r="10" className="fill-primary" />
        <motion.path
          d="M9 12l2 2l4 -4"
          fill="none"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-primary-foreground"
          initial={still ? false : { pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 1 }}
          transition={{
            pathLength: { duration: 0.22, delay: 0.1, ease: EASE_OUT },
            opacity: { duration: 0.01, delay: 0.1 },
          }}
        />
      </svg>
    </motion.span>
  );
}

export function ConnectView({ reason, onOpen }: { reason: string; onOpen: () => void }) {
  return (
    // A reason too long for a narrow window wraps; the button keeps its line.
    <div className="flex min-h-10 max-w-[min(420px,calc(100vw-32px))] items-center gap-3 py-1.5 pr-1.5 pl-3.5 text-[14px]">
      <span className="min-w-0 leading-[1.35]">{reason}</span>
      <button
        type="button"
        onClick={onOpen}
        className="h-7 shrink-0 rounded-[12px] bg-primary px-2.5 text-[13px] font-medium whitespace-nowrap text-primary-foreground"
      >
        Open settings
      </button>
    </div>
  );
}

export function MessageView({ text, tone }: { text: string; tone: "error" | "info" }): ReactNode {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      // Up to three lines: a model error has to be readable, and there is no hover to reveal it.
      className="flex max-w-[min(420px,calc(100vw-32px))] items-start gap-2 px-3.5 py-[9px] text-[13px] leading-[18px] font-medium"
    >
      {tone === "error" && <span aria-hidden className="mt-[6px] size-1.5 shrink-0 rounded-full bg-destructive" />}
      <span className="line-clamp-3 min-w-0 [overflow-wrap:anywhere]">{text}</span>
    </div>
  );
}
