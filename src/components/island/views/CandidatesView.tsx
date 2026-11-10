import { IconChevronLeft, IconChevronRight } from "@tabler/icons-react";
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from "motion/react";
import { useCallback, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { preview } from "@/lib/snippets";
import { cn } from "@/lib/utils";
import type { Candidate } from "@/lib/words/engine";
import { EASE_OUT, PICK_SPRING, shortName } from "../look";
import type { IslandState } from "../state";

/** The blue pill's clip: a box from the row's top-left. */
const box = (left: number, width: number, top: number, height: number) =>
  `xywh(${left}px ${top}px ${width}px ${height}px round 999px)`;

/** The pill leaving by one end when the highlight loops round to the other. */
const LOOP_OUT = { duration: 0.12, ease: [0.4, 0, 1, 1] } as const;

/** Room kept clear of the chevrons when a Candidate is revealed, in pixels. */
const ARROW_ROOM = 68;

export function CandidatesView({
  state,
  onPick,
}: {
  state: Extract<IslandState, { kind: "candidates" }>;
  onPick: (i: number) => void;
}) {
  const typed = state.word.word.toLowerCase();
  // Pick Mode, or the first one picked from the start ("Select the first suggestion").
  const active = state.highlight;
  const reduce = useReducedMotion();
  const viewportRef = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const wasPicking = useRef(false);
  // Motion values, not `animate` targets: set straight from the layout effect,
  // so the pill lands even when the view mounts already in Pick Mode. The pill
  // is a box from the row's top-left (xywh), never an inset from its right:
  // typing changes the row's width, and the new row paints a frame before the
  // pill's values catch up. Held from the right, the pill jumps wide for it.
  const pillLeft = useMotionValue(0);
  const pillWidth = useMotionValue(0);
  const pillTop = useMotionValue(0);
  const pillHeight = useMotionValue(0);
  const clipPath = useTransform(() => box(pillLeft.get(), pillWidth.get(), pillTop.get(), pillHeight.get()));
  /** Where the pill is headed, so a resize that lands on the same spot leaves a glide running. */
  const target = useRef("");
  // Set with the pill's box, never later: a pill that fades in on its own
  // trails the Island's entrance, and the white row shows through first.
  const pillOpacity = useMotionValue(0);
  const pillRef = useRef<HTMLDivElement>(null);
  /** The highlight last pinned, to tell a loop round the ends from a step. */
  const lastActive = useRef(-1);
  /** Counts pins, so a loop's second half is dropped when the highlight has moved on. */
  const pins = useRef(0);
  const [edges, setEdges] = useState({ overflow: false, left: false, right: false, rtl: false });

  // The pill is a clip of the blue copy, measured off the real buttons. False
  // while there is nothing laid out to measure (the popover not shown yet).
  // `loop`: Tab or an arrow went past the last Candidate to the first (or back):
  // the pill leaves by that end and comes in from the other, as a carousel
  // would, rather than sliding back over every Candidate.
  const pin = useCallback(
    (glide: boolean, loop = false) => {
      const item = rowRef.current?.children[active] as HTMLElement | undefined;
      const wrap = wrapRef.current;
      if (!item || !wrap?.offsetWidth) return false;
      const to = [item.offsetLeft, item.offsetWidth, item.offsetTop, item.offsetHeight];
      const key = to.join(" ");
      if (key !== target.current || !glide) {
        target.current = key;
        const run = ++pins.current;
        const values = [pillLeft, pillWidth, pillTop, pillHeight];
        if (glide && loop) {
          // Out: squeeze into the end it was heading for. In: grow from the other end.
          const out = to[0] < pillLeft.get() ? wrap.offsetWidth : 0;
          const leaving = [animate(pillLeft, out, LOOP_OUT), animate(pillWidth, 0, LOOP_OUT)];
          void Promise.all(leaving).then(() => {
            if (run !== pins.current) return;
            pillLeft.jump(out ? 0 : wrap.offsetWidth);
            pillTop.jump(to[2]);
            pillHeight.jump(to[3]);
            void animate(pillLeft, to[0], PICK_SPRING);
            void animate(pillWidth, to[1], PICK_SPRING);
          });
        } else {
          // A new word grows or shrinks the pill from where it is now; a jump lands it.
          values.forEach((v, i) => (glide ? void animate(v, to[i], PICK_SPRING) : v.jump(to[i])));
        }
      }
      pillOpacity.jump(1);
      // Motion writes jumped values on the next frame. The first measure that
      // works comes from the ResizeObserver, in the frame the popover first
      // paints (it opens after this view's layout effect), so land it now too.
      const pill = pillRef.current;
      if (pill && !glide) {
        pill.style.clipPath = box(to[0], to[1], to[2], to[3]);
        pill.style.opacity = "1";
      }
      wasPicking.current = true;
      return true;
    },
    [active, pillLeft, pillWidth, pillTop, pillHeight, pillOpacity],
  );
  // First layout (the view can mount already in Pick Mode) or fonts loading:
  // re-pin. Once the pill shows, the words changing under it glide it.
  const repin = useEffectEvent(() => {
    if (active >= 0) pin(wasPicking.current && !reduce);
  });

  useLayoutEffect(() => {
    const from = lastActive.current;
    lastActive.current = active;
    if (active < 0) {
      wasPicking.current = false;
      if (reduce) pillOpacity.jump(0);
      else void animate(pillOpacity, 0, { duration: 0.16, ease: EASE_OUT });
      return;
    }
    // Entering Pick Mode places the pill where it lands; only moves between Candidates glide.
    const loop = from >= 0 && (state.step === 1 ? active < from : state.step === -1 && active > from);
    pin(wasPicking.current && !reduce, loop);
  }, [active, state.candidates, state.step, pin, reduce, pillOpacity]);

  // Too many long Candidates for the width: the strip scrolls, with a chevron
  // and a fade on each side that has more (like the Tabs overflow).
  const measure = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const max = Math.max(0, viewport.scrollWidth - viewport.clientWidth);
    // RTL pages give a negative scrollLeft.
    const rtl = getComputedStyle(viewport).direction === "rtl";
    const fromLeft = Math.max(0, Math.min(max, rtl ? max + viewport.scrollLeft : viewport.scrollLeft));
    const next = { overflow: max > 1, left: fromLeft > 1, right: fromLeft < max - 1, rtl };
    setEdges((prev) =>
      prev.overflow === next.overflow && prev.left === next.left && prev.right === next.right && prev.rtl === next.rtl
        ? prev
        : next,
    );
  }, []);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const row = rowRef.current;
    if (!viewport || !row) return;
    const observer = new ResizeObserver(() => {
      measure();
      repin();
    });
    observer.observe(viewport);
    observer.observe(row);
    viewport.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", measure);
    };
  }, [measure]);

  // The picked Candidate always scrolls into view, clear of the chevrons.
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const item = active >= 0 ? (rowRef.current?.children[active] as HTMLElement | undefined) : undefined;
    if (!viewport || !item || !edges.overflow) return;
    const frame = viewport.getBoundingClientRect();
    const box = item.getBoundingClientRect();
    const left = frame.left + ARROW_ROOM;
    const right = frame.right - ARROW_ROOM;
    const delta = box.left < left ? box.left - left : box.right > right ? box.right - right : 0;
    // Scroll only the strip; scrollIntoView could also scroll the page.
    if (delta) viewport.scrollBy({ left: delta, behavior: wasPicking.current && !reduce ? "smooth" : "instant" });
  }, [active, edges.overflow, reduce]);

  const scroll = (direction: number) => {
    const viewport = viewportRef.current;
    if (viewport)
      viewport.scrollBy({ left: direction * viewport.clientWidth * 0.7, behavior: reduce ? "instant" : "smooth" });
  };

  const label = (c: Candidate, i: number, onBlue: boolean) => {
    if (c.kind === "snippet") {
      // A Snippet shows its name, then the start of what it types.
      return (
        <span className="flex items-baseline gap-1.5 leading-none">
          <span
            className={cn("text-[11px] leading-none tabular-nums", onBlue ? "text-white" : "text-muted-foreground")}
          >
            {i + 1}
          </span>
          <span className={cn("text-[13px] leading-none font-medium", onBlue ? "text-white" : "text-muted-foreground")}>
            {/* Isolated, so a right-to-left page can't move the ";" or reorder the chip. */}
            <bdi>;{shortName(c.trigger ?? "")}</bdi>
          </span>
          <span className="text-[15px] leading-none">
            <bdi>{preview(c.word)}</bdi>
          </span>
        </span>
      );
    }
    const completion = c.kind === "completion" && c.word.toLowerCase().startsWith(typed);
    // One line box for both, so the number sits on the word's baseline.
    return (
      <span className="flex items-baseline gap-1.5 leading-none">
        <span className={cn("text-[11px] leading-none tabular-nums", onBlue ? "text-white" : "text-muted-foreground")}>
          {i + 1}
        </span>
        <span className="text-[16px] leading-none">
          {c.word === "" ? (
            // A grammar fix that takes the words out (a repeated "the the").
            <span className={onBlue ? "text-white" : "text-muted-foreground"}>Remove</span>
          ) : completion ? (
            <>
              <span className={onBlue ? "text-white" : "text-muted-foreground"}>{c.word.slice(0, typed.length)}</span>
              {c.word.slice(typed.length)}
            </>
          ) : (
            c.word
          )}
        </span>
      </span>
    );
  };

  const item = "flex items-center px-3 rounded-full h-9 whitespace-nowrap";
  const arrow = cn(
    "absolute inset-y-0 z-20 grid w-9 place-items-center text-muted-foreground outline-none hover:text-foreground",
    "transition-[opacity,color] duration-150 disabled:pointer-events-none disabled:opacity-0",
  );
  // The side with more Candidates is clear under its chevron, then fades in.
  const mask = `linear-gradient(to right, ${edges.left ? "transparent 36px, #000 68px" : "#000 0px"}, ${
    edges.right ? "#000 calc(100% - 68px), transparent calc(100% - 36px)" : "#000 100%"
  })`;
  return (
    <div className="relative flex h-11 max-w-[min(600px,calc(100vw-32px))] items-center">
      {state.mark?.label && (
        // What kind of grammar slip, in a few words; the listbox's name reads it out.
        // As tall as a Candidate (h-9 in the h-11 pill), so the 4px gap around it matches theirs.
        <span aria-hidden className="flex shrink-0 items-center gap-1 pl-1">
          <span className="flex h-9 items-center rounded-full bg-amber-500/15 px-3 text-[13px] leading-none font-medium whitespace-nowrap text-amber-800 dark:text-amber-300">
            {state.mark.label}
          </span>
          <span className="h-[18px] w-px bg-border" />
        </span>
      )}
      {edges.overflow && (
        <button
          type="button"
          tabIndex={-1}
          // Named by where they lead: in RTL the left one goes to later Candidates.
          aria-label={edges.rtl ? "More suggestions" : "Earlier suggestions"}
          disabled={!edges.left}
          onClick={() => scroll(-1)}
          className={cn(arrow, "left-0 pl-1")}
        >
          <IconChevronLeft size={16} stroke={2} />
        </button>
      )}
      <div
        ref={viewportRef}
        className="min-w-0 [scrollbar-width:none] overflow-x-auto overscroll-x-contain [&::-webkit-scrollbar]:hidden"
        style={edges.overflow ? { maskImage: mask } : undefined}
      >
        <div className="w-max px-1">
          <div ref={wrapRef} className="relative">
            <div
              ref={rowRef}
              role="listbox"
              aria-label={
                state.candidates[0]?.kind === "snippet"
                  ? "Snippets"
                  : state.mark?.kind === "grammar"
                    ? [state.mark.label, state.mark.message].filter(Boolean).join(". ") || "Grammar suggestions"
                    : "Spelling suggestions"
              }
              className="flex items-center gap-0.5"
            >
              {state.candidates.map((c, i) => (
                <button
                  key={c.trigger ?? c.word}
                  type="button"
                  role="option"
                  aria-selected={i === active}
                  aria-label={c.kind === "snippet" ? `;${c.trigger} ${preview(c.word)}` : undefined}
                  onClick={() => onPick(i)}
                  className={cn(
                    item,
                    "text-foreground transition-[background-color] duration-150 outline-none",
                    // In Pick Mode the blue is the only highlight.
                    active < 0 && "hover:bg-foreground/[0.07] dark:hover:bg-foreground/[0.11]",
                  )}
                >
                  {label(c, i, false)}
                </button>
              ))}
            </div>
            {/*
              The blue pill is this white-on-blue copy of the row, clipped to the
              picked Candidate. Text and pill are one layer, so the colour change
              can never run ahead of or behind the blue.
            */}
            <motion.div
              ref={pillRef}
              aria-hidden
              className="pointer-events-none absolute inset-0 flex items-center gap-0.5 bg-primary text-white"
              style={{ clipPath, opacity: pillOpacity }}
            >
              {state.candidates.map((c, i) => (
                <span key={c.trigger ?? c.word} className={item}>
                  {label(c, i, true)}
                </span>
              ))}
            </motion.div>
          </div>
        </div>
      </div>
      {edges.overflow && (
        <button
          type="button"
          tabIndex={-1}
          aria-label={edges.rtl ? "Earlier suggestions" : "More suggestions"}
          disabled={!edges.right}
          onClick={() => scroll(1)}
          className={cn(arrow, "right-0 pr-1")}
        >
          <IconChevronRight size={16} stroke={2} />
        </button>
      )}
    </div>
  );
}
