import { IconCheck, IconCopy, IconCursorText, IconReplace } from "@tabler/icons-react";
import { animate, AnimatePresence, motion, useMotionValue, useReducedMotion } from "motion/react";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { ActionSwapIcon } from "@/components/motion/action-swap";
import { Loader } from "@/components/motion/loader";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { diffWords } from "@/lib/diff";
import { chargeKeyLabel, KeyCaps } from "@/lib/keys";
import type { ChargeKey, WritingMode } from "@/lib/storage";
import { cn } from "@/lib/utils";
import { EASE_OUT, FOOTER_BUTTON, PICK_FILL, PICK_SPRING, TEXT_FADE } from "../look";

export function RewritesView({
  rewrites,
  chargeKey,
  original,
  highlightChanges,
  highlight,
  applied,
  streaming,
  onPick,
  onRefine,
  onClose,
}: {
  rewrites: string[];
  chargeKey: ChargeKey;
  original: string;
  highlightChanges: boolean;
  highlight: number;
  /** The Rewrite applied while the list stayed open: a check takes its number's place. */
  applied?: number;
  streaming: boolean;
  onPick: (i: number, mode?: WritingMode, linger?: number) => Promise<boolean>;
  onRefine: () => void;
  onClose: () => void;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  // The keys' highlight wins; without one (while writing) the pointer leads.
  const [hovered, setHovered] = useState<number | null>(null);
  const pill = useRowPill(listRef, highlight >= 0 ? highlight : (hovered ?? -1), !!reduce);
  // ↑/↓ can highlight a Rewrite below the fold: bring it into view, clear of
  // the fades. One taller than the list shows its start.
  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const row = scroller?.querySelector<HTMLElement>(`[data-rewrite="${highlight}"]`);
    if (!scroller || !row) return;
    const frame = scroller.getBoundingClientRect();
    const box = row.getBoundingClientRect();
    const top = frame.top + REVEAL_ROOM;
    const bottom = frame.bottom - REVEAL_ROOM;
    const delta =
      box.top < top ? box.top - top : box.bottom > bottom ? Math.min(box.bottom - bottom, box.top - top) : 0;
    // Scroll only the list; scrollIntoView could also scroll the page.
    if (delta) scroller.scrollBy({ top: delta, behavior: reduce ? "instant" : "smooth" });
  }, [highlight, reduce]);

  // Which ends have more to scroll to. shadcn's scroll-fade-y draws the mask;
  // its scroll-driven animation doesn't survive the build (the minifier folds
  // animation-timeline into a shorthand Chrome rejects), so this sets its
  // inputs. State changes only when an end flips, never per scroll frame.
  const [ends, setEnds] = useState({ top: false, bottom: false });
  const measure = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const top = el.scrollTop > 1;
    const bottom = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setEnds((prev) => (prev.top === top && prev.bottom === bottom ? prev : { top, bottom }));
  }, []);
  useLayoutEffect(measure, [measure, rewrites]);
  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [measure]);

  return (
    <div
      role="listbox"
      aria-label="Rewrites"
      aria-busy={streaming}
      className="flex w-[min(520px,calc(100vw-32px))] flex-col p-1.5"
    >
      {/* The fade shows there is more above or below (shadcn's scroll-fade). */}
      <div
        ref={scrollerRef}
        // Never sideways: the text wraps anywhere. (overflow-y alone would make x scrollable too.)
        className="max-h-[min(52vh,420px)] scroll-fade-y [scrollbar-width:thin] overflow-x-hidden overflow-y-auto overscroll-contain"
        style={
          {
            "--scroll-fade-t": ends.top ? "var(--_scroll-fade-size-t)" : "0px",
            "--scroll-fade-b": ends.bottom ? "var(--_scroll-fade-size-b)" : "0px",
          } as CSSProperties
        }
      >
        <div ref={listRef} className="relative flex flex-col gap-0.5" onMouseLeave={() => setHovered(null)}>
          <motion.div aria-hidden className={cn("pointer-events-none absolute inset-0", PICK_FILL)} style={pill} />
          {rewrites.map((text, i) => {
            const active = i === highlight;
            const last = streaming && i === rewrites.length - 1;
            return (
              // The action buttons sit beside the option, not inside it: a
              // button can't hold another button.
              <div
                key={String(i)}
                role="none"
                data-rewrite={i}
                className="group/row relative"
                onMouseEnter={() => setHovered(i)}
                onFocus={() => setHovered(i)}
              >
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => !streaming && void onPick(i)}
                  className="flex w-full rounded-[16px] px-3 py-2.5 text-start outline-none"
                >
                  <span className="flex w-full min-w-0 items-baseline gap-2.5">
                    <span
                      className={cn(
                        "w-3 shrink-0 text-[12px] tabular-nums",
                        TEXT_FADE,
                        active ? "font-medium text-foreground" : "text-muted-foreground",
                      )}
                    >
                      {/* The number turns into a check where the Rewrite went in, and back. */}
                      <ActionSwapIcon value={applied === i ? "applied" : "index"} className="overflow-visible">
                        {applied === i ? (
                          <IconCheck aria-hidden size={12} stroke={2.5} className="text-primary" />
                        ) : (
                          <span aria-hidden>{i + 1}</span>
                        )}
                      </ActionSwapIcon>
                      <span className="sr-only">{applied === i ? "Applied" : i + 1}</span>
                    </span>
                    {/* `anywhere`, not break-words: only it lets a long link shrink the row. */}
                    <span className="min-w-0 flex-1 text-[14px] leading-[1.5] [overflow-wrap:anywhere] whitespace-pre-wrap">
                      {/* Room for the row buttons on the first line only; later lines use the full width. */}
                      <span aria-hidden className="float-end h-[21px] w-[88px]" />
                      {/* Fresh text from an empty box has nothing to compare against. */}
                      {highlightChanges && !streaming && original.trim() ? (
                        <Diffed original={original} text={text} />
                      ) : (
                        text
                      )}
                      {last && <span aria-hidden className="island-caret" />}
                    </span>
                  </span>
                </button>
                {!streaming && <RowActions n={i + 1} onAct={(mode) => onPick(i, mode, CLOSE_AFTER_MS)} />}
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex items-center gap-1.5 px-3 pt-1.5 pb-1 text-[12px] text-muted-foreground">
        <KbdGroup>
          <Kbd>{rewrites.length > 1 ? `1–${rewrites.length}` : "1"}</Kbd>
          <KeyCaps hotkey="Enter" />
        </KbdGroup>
        <span>apply</span>
        <span className="-mr-1 ml-auto flex items-center gap-0.5">
          {streaming ? (
            <span className="flex items-center gap-1.5 px-1">
              {/* Own presence: keeps the morph loop running even if this view is the first shown. */}
              <AnimatePresence>
                <Loader key="writing" variant="morph" size={12} speed={0.6} label="Writing" className="text-primary" />
              </AnimatePresence>{" "}
              Writing…
            </span>
          ) : (
            <button type="button" tabIndex={-1} onClick={onRefine} className={FOOTER_BUTTON}>
              <Kbd>{chargeKeyLabel(chargeKey)}</Kbd> to refine
            </button>
          )}
          <button type="button" tabIndex={-1} onClick={onClose} className={FOOTER_BUTTON}>
            <KeyCaps hotkey="Escape" /> close
          </button>
        </span>
      </div>
    </div>
  );
}

/**
 * The grey pill behind the active Rewrite: one layer the size of the list,
 * clipped to the row, measured from the rows' offsets inside the list. The
 * Island slides sideways to stay on screen while it grows, so a pill measured
 * in screen coordinates (a shared-layout `layoutId`) would slide from where
 * the list used to be, and poke out of it. Offsets don't move with the Island.
 */
function useRowPill(listRef: RefObject<HTMLDivElement | null>, active: number, reduce: boolean) {
  const clipPath = useMotionValue("inset(0px 0px 100% 0px round 16px)");
  const opacity = useMotionValue(0);
  const shown = useRef(false);

  const pin = useEffectEvent((glide: boolean) => {
    const list = listRef.current;
    const row = active >= 0 ? list?.querySelector<HTMLElement>(`[data-rewrite="${active}"]`) : null;
    if (!list || !row) {
      if (shown.current) void animate(opacity, 0, { duration: reduce ? 0 : 0.15, ease: EASE_OUT });
      shown.current = false;
      return;
    }
    const bottom = list.offsetHeight - row.offsetTop - row.offsetHeight;
    const value = `inset(${row.offsetTop}px 0px ${bottom}px 0px round 16px)`;
    // Gliding between rows; appearing (or text reflowing) places it outright.
    if (glide && shown.current && !reduce) void animate(clipPath, value, PICK_SPRING);
    else clipPath.jump(value);
    if (!shown.current) void animate(opacity, 1, { duration: reduce ? 0 : 0.15, ease: EASE_OUT });
    shown.current = true;
  });

  useLayoutEffect(() => pin(true), [active]);
  // Streaming text and the change marks resize rows: follow without a glide.
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const observer = new ResizeObserver(() => pin(false));
    observer.observe(list);
    return () => observer.disconnect();
  }, [listRef]);

  return { clipPath, opacity };
}

/** Space kept between a revealed Rewrite and the list's edge, clear of its fade (40px), in pixels. */
const REVEAL_ROOM = 40;

/** How long a button's check shows before the Island closes, or before the buttons work again. */
const CLOSE_AFTER_MS = 520;

const ROW_ACTIONS: { mode: WritingMode; label: string; name: (n: number) => string; icon: ReactNode }[] = [
  {
    mode: "replace",
    label: "Replace",
    name: (n) => `Replace with Rewrite ${n}`,
    icon: <IconReplace size={16} stroke={1.75} />,
  },
  {
    mode: "insert",
    label: "Insert at cursor",
    name: (n) => `Insert Rewrite ${n} at the cursor`,
    icon: <IconCursorText size={16} stroke={1.75} />,
  },
  { mode: "copy", label: "Copy", name: (n) => `Copy Rewrite ${n}`, icon: <IconCopy size={16} stroke={1.75} /> },
];

/**
 * Replace, Insert and Copy for one Rewrite, whatever the Writing setting says.
 * They show on row hover; the pressed one rolls to a check, then the Island
 * closes, or (left open) the check rolls back. A note (page blocked copying)
 * replaces the list instead.
 */
function RowActions({ n, onAct }: { n: number; onAct: (mode: WritingMode) => Promise<boolean> }) {
  const [done, setDone] = useState<WritingMode | null>(null);
  useEffect(() => {
    if (!done) return;
    const timer = window.setTimeout(() => setDone(null), CLOSE_AFTER_MS + 400);
    return () => window.clearTimeout(timer);
  }, [done]);
  return (
    <div
      className={cn(
        "absolute end-2 top-[7px] flex gap-0.5",
        "group-hover/row:scale-100 group-hover/row:opacity-100 focus-within:scale-100 focus-within:opacity-100",
        "origin-right transition-[opacity,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] rtl:origin-left",
        // The check stays up for its moment even after the pointer leaves.
        done ? "scale-100 opacity-100" : "scale-95 opacity-0",
      )}
    >
      {ROW_ACTIONS.map(({ mode, label, name, icon }) => (
        <button
          key={mode}
          type="button"
          aria-label={done === mode ? "Done" : name(n)}
          title={label}
          disabled={done !== null}
          onClick={() => void onAct(mode).then((ok) => ok && setDone(mode))}
          className={cn(
            "grid size-7 place-items-center rounded-full text-muted-foreground outline-none",
            "hover:bg-foreground/[0.07] hover:text-foreground focus-visible:text-foreground dark:hover:bg-foreground/[0.11]",
            "transition-[color,background-color] duration-150",
            done === mode && "text-foreground",
          )}
        >
          <ActionSwapIcon value={done === mode ? "done" : "idle"} animation="cascade" className="size-4">
            {done === mode ? <IconCheck size={16} stroke={2} /> : icon}
          </ActionSwapIcon>
        </button>
      ))}
    </div>
  );
}

/** A Rewrite with the words it changed marked, compared with the original. */
function Diffed({ original, text }: { original: string; text: string }) {
  const parts = useMemo(() => diffWords(original, text), [original, text]);
  return (
    <>
      {parts.map((p, i) =>
        p.changed ? (
          <mark key={i} className="rounded-[4px] bg-primary/[0.13] px-px text-inherit dark:bg-primary/[0.3]">
            {p.text}
          </mark>
        ) : (
          <span key={i}>{p.text}</span>
        ),
      )}
    </>
  );
}
