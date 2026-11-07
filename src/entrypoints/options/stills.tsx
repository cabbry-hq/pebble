/**
 * Small pictures of the Island and a text box for the AI rewrites page, so
 * each setting shows where it takes effect. Drawn in HTML so they follow the
 * theme, and fed the same diff the Island uses to mark changed words.
 */
import { IconArrowRight, IconClipboardCheck, IconCopy, IconCursorText, IconReplace } from "@tabler/icons-react";
import { motion, useReducedMotion } from "motion/react";
import { useMemo, type ReactNode } from "react";
import { diffWords } from "@/lib/diff";
import type { WritingMode } from "@/lib/storage";
import { cn } from "@/lib/utils";

const TYPED = "i relly want to go their tommorow";
const REWRITES = ["I really want to go there tomorrow.", "I'd really like to go there tomorrow."];

/** The Island's rewrites, in miniature. */
function MiniIsland({ highlight }: { highlight: boolean }) {
  return (
    <div className="w-full rounded-[18px] bg-popover p-1 shadow-[0_10px_28px_-10px_rgb(0_0_0/0.28),0_2px_6px_-2px_rgb(0_0_0/0.1)] ring-1 ring-foreground/[0.08] dark:ring-foreground/[0.12]">
      {REWRITES.map((text, i) => (
        <div
          key={i}
          className={cn(
            "flex items-baseline gap-2 rounded-[14px] px-2.5 py-[7px] text-[12.5px] leading-[1.45]",
            i === 0 && "bg-foreground/[0.06]",
          )}
        >
          <span className={cn("w-2.5 shrink-0 text-[11px] tabular-nums", i === 0 ? "font-medium text-foreground" : "text-muted-foreground")}>
            {i + 1}
          </span>
          <span className="min-w-0">{highlight ? <Marked text={text} /> : text}</span>
        </div>
      ))}
    </div>
  );
}

function Marked({ text }: { text: string }) {
  const parts = useMemo(() => diffWords(TYPED, text), [text]);
  return (
    <>
      {parts.map((p, i) =>
        p.changed ? (
          <mark key={i} className="rounded-[3px] bg-primary/[0.13] px-px text-inherit dark:bg-primary/[0.3]">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}

const Caret = () => <span className="ml-px inline-block h-[1.15em] w-px translate-y-[3px] bg-primary" />;

/** Someone's text box on a site. */
function MiniField({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        "relative min-h-[62px] w-full rounded-[10px] border border-foreground/[0.12] bg-background px-3 py-2.5 text-[12.5px] leading-[1.55]",
        className,
      )}
    >
      {children}
    </div>
  );
}

function Figure({ caption, children }: { caption: ReactNode; children: ReactNode }) {
  return (
    <figure className="flex min-w-0 flex-col items-center gap-2.5">
      {children}
      <figcaption className="text-center text-[11.5px] leading-4 text-muted-foreground">{caption}</figcaption>
    </figure>
  );
}

/** A soft fade between versions of a picture; the reduced-motion setting gets none. */
function Swap({ id, children }: { id: string; children: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <motion.div key={id} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }} className="w-full">
      {children}
    </motion.div>
  );
}

const WHERE: Record<WritingMode, string> = {
  replace: "Your text box: the rewrite replaces your text",
  insert: "Your text box: the rewrite goes in at the caret",
  copy: "Your clipboard: the page is left as it was",
};

/** Picking a rewrite in the Island, and what happens in the text box for this writing mode. */
export function ModeStill({ mode, highlight }: { mode: WritingMode; highlight: boolean }) {
  return (
    <div className="mx-auto grid max-w-[560px] items-start gap-4 sm:grid-cols-[1fr_auto_1fr]">
      <Figure caption={highlight ? "The Island, with the changed words marked" : "The Island"}>
        <MiniIsland highlight={highlight} />
      </Figure>
      <IconArrowRight className="mx-auto hidden size-4 text-muted-foreground sm:mt-[30px] sm:block" stroke={1.75} />
      <Figure caption={WHERE[mode]}>
        <Swap id={mode}>
          {mode === "replace" ? (
            <MiniField>
              {REWRITES[0]}
              <Caret />
            </MiniField>
          ) : mode === "insert" ? (
            <MiniField>
              {TYPED}{" "}
              <span className="rounded-[3px] bg-primary/[0.1] text-foreground dark:bg-primary/[0.25]">{REWRITES[0]}</span>
              <Caret />
            </MiniField>
          ) : (
            <MiniField className="text-muted-foreground">
              {TYPED}
              <span className="absolute -top-2.5 right-2 flex items-center gap-1 rounded-full bg-foreground px-2 py-0.5 text-[11px] font-medium text-background">
                <IconClipboardCheck className="size-3" stroke={2} /> Copied
              </span>
            </MiniField>
          )}
        </Swap>
      </Figure>
    </div>
  );
}

/** The end of a hovered rewrite, zoomed in: its Replace, Insert and Copy buttons. */
export function RowButtonsStill() {
  return (
    <div className="mx-auto w-fit max-w-full rounded-[24px] bg-popover p-1.5 shadow-[0_10px_28px_-10px_rgb(0_0_0/0.28),0_2px_6px_-2px_rgb(0_0_0/0.1)] ring-1 ring-foreground/[0.08] dark:ring-foreground/[0.12]">
      <div className="flex items-center gap-3 rounded-[19px] bg-foreground/[0.06] py-2 ps-4 pe-2">
        {/* The rewrite runs on off the picture's edge. */}
        <span className="whitespace-nowrap text-[17px] text-foreground/80 [mask-image:linear-gradient(to_right,transparent,black_60%)] rtl:[mask-image:linear-gradient(to_left,transparent,black_60%)]">
          go there tomorrow.
        </span>
        <span className="flex gap-1">
          {[IconReplace, IconCursorText, IconCopy].map((Glyph, i) => (
            <span key={i} className="grid size-11 place-items-center rounded-full text-muted-foreground">
              <Glyph size={22} stroke={1.75} />
            </span>
          ))}
        </span>
      </div>
    </div>
  );
}
