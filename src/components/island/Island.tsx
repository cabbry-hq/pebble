import {
  autoUpdate,
  flip,
  hide,
  offset,
  platform,
  shift,
  useFloating,
  type Middleware,
  type VirtualElement,
} from "@floating-ui/react-dom";
import {
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconCopy,
  IconCursorText,
  IconPalette,
  IconReplace,
} from "@tabler/icons-react";
import {
  animate,
  AnimatePresence,
  motion,
  MotionConfig,
  useIsPresent,
  useMotionValue,
  useReducedMotion,
  useTransform,
} from "motion/react";
import {
  memo,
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
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import { ActionSwapIcon } from "@/components/motion/action-swap";
import { Loader } from "@/components/motion/loader";
import { TextCascade } from "@/components/motion/text-cascade";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { diffWords } from "@/lib/diff";
import { chargeKeyLabel, KeyCaps } from "@/lib/keys";
import { preview } from "@/lib/snippets";
import type { ChargeKey, WritingMode } from "@/lib/storage";
import { cn } from "@/lib/utils";
import type { Candidate } from "@/lib/words/engine";
import type { IslandState } from "./state";
import type { IslandController } from "./use-island";

/** A long Snippet name, cut so the preview of what it types keeps its room. */
function shortName(name: string, max = 12): string {
  return name.length > max ? `${name.slice(0, max - 1)}…` : name;
}

/**
 * The shell springs its real width and height toward the measured content
 * (like beui's and cult-ui's dynamic islands), instead of Motion's transform
 * `layout`: scale-based layout distorts children, shadows and corners for a
 * frame whenever the content swaps. The radius is constant; the browser
 * clamps it to half the height, so the bar is a true pill and taller shapes
 * become rounded rectangles with no corner animation at all.
 */
const SHELL_SPRING = { type: "spring", duration: 0.45, bounce: 0.16 } as const;
const RADIUS = 22;
const EASE_OUT = [0.23, 1, 0.32, 1] as const;
/** Content swaps: a quick fade, no blur, so text never smears across a resize. */
const SWAP = { duration: 0.14, ease: EASE_OUT } as const;
/** The Rewrites highlight: a soft grey pill. */
const PICK_FILL = "bg-foreground/[0.07] dark:bg-foreground/[0.11]";

/** The blue Pick pill gliding between Candidates. */
const PICK_SPRING = { type: "spring", visualDuration: 0.3, bounce: 0.12 } as const;

const TEXT_FADE = "transition-[color] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)]";

/** Drop events a script dispatched, before any of the Island's handlers see them. */
function stopFake(e: SyntheticEvent) {
  if (!e.nativeEvent.isTrusted) e.stopPropagation();
}

/** Each shape gets one key so content crossfades only when the shape really changes. */
function viewKey(state: IslandState): string {
  if (state.kind === "generating" || state.kind === "rewrites") {
    return state.rewrites.length ? "rewrites" : "charge";
  }
  // Charging and waiting are one shape (see ChargeView).
  return state.kind === "charging" ? "charge" : state.kind;
}

/**
 * Floating UI's view of the anchor as of its last placement: the box and the
 * viewport's height, for pinning the shell's near edge. Placement runs on every
 * change, scroll and resize, so the edge follows without the Island reading
 * the page while it renders.
 */
interface AnchorBox {
  top: number;
  height: number;
  viewport: number;
}
const anchorBox: Middleware = {
  name: "anchorBox",
  fn: ({ rects }) => ({
    data: { top: rects.reference.y, height: rects.reference.height, viewport: window.innerHeight } satisfies AnchorBox,
  }),
};

export function Island({ controller }: { controller: IslandController }) {
  const { state, anchorTick, onViewportChange } = controller;
  // Site on/off notices show even while the Island is turned off for this site.
  const visible = state.kind !== "hidden" && !isEmpty(state) && (controller.enabled || state.kind === "message");

  // A new session each time the Island appears: a fresh element, fresh size and
  // fresh placement, never the leftovers of the one that just faded out.
  const [session, setSession] = useState({ id: 0, visible: false });
  if (visible !== session.visible) {
    // React's "adjust state while rendering". The new session's shell opens at
    // its content's size (measure) instead of springing from the last one.
    setSession({ id: visible ? session.id + 1 : session.id, visible });
  }

  // Floating UI asks where the anchor is from its own effects and observers;
  // it gets the anchor of the last committed render.
  const anchorRef = useRef(controller.anchor);
  useLayoutEffect(() => {
    anchorRef.current = controller.anchor;
  });
  const reference = useMemo<VirtualElement>(
    () => ({
      getBoundingClientRect() {
        const r = anchorRef.current();
        if (!r) return new DOMRect(-9999, -9999, 0, 0);
        return new DOMRect(r.left, r.top, 1, r.height);
      },
    }),
    [],
  );

  const { refs, x, placement, middlewareData, update, isPositioned } = useFloating({
    open: visible,
    strategy: "fixed",
    placement: controller.preferAbove ? "top-start" : "bottom-start",
    middleware: [
      offset(8),
      flip({ padding: 8, fallbackPlacements: [controller.preferAbove ? "bottom-start" : "top-start"] }),
      shift({ padding: 8 }),
      hide({ strategy: "referenceHidden" }),
      anchorBox,
    ],
    // The Island is a fixed, top-layer element: always measure against the viewport.
    platform: { ...platform, getOffsetParent: () => window },
    whileElementsMounted: (ref, floating, upd) =>
      autoUpdate(ref, floating, upd, {
        ancestorScroll: false,
        ancestorResize: false,
        layoutShift: false,
      }),
  });
  useLayoutEffect(() => refs.setReference(reference), [refs, reference]);
  useLayoutEffect(() => {
    if (visible) update();
  }, [anchorTick, state, visible, update]);

  // Scrolling and resizing reposition the shell without re-rendering the views:
  // update() re-renders this component only when the placement actually changed
  // (the viewport's height is part of it, for the bottom-pinned edge).
  useEffect(() => {
    if (!visible) return;
    return onViewportChange(() => update());
  }, [visible, onViewportChange, update]);

  const above = placement.startsWith("top");
  // Pin the edge nearest the text, so growing never moves it: top edge below the
  // line, bottom edge above it.
  const box = middlewareData.anchorBox as AnchorBox | undefined;
  const edge = box
    ? above
      ? { bottom: Math.round(box.viewport - box.top + 8) }
      : { top: Math.round(box.top + box.height + 8) }
    : { top: -9999 };
  // Each session paints its hidden pose for a frame before it may show. Motion
  // drops a change of target that lands before its first frame: a session
  // positioned that fast (the anchor measured in the same frame) stayed at
  // opacity 0, invisible but clickable, for the rest of its life.
  const [painted, setPainted] = useState(-1);
  useEffect(() => {
    if (!visible) return;
    const id = requestAnimationFrame(() => setPainted(session.id));
    return () => cancelAnimationFrame(id);
  }, [visible, session.id]);
  const shown = painted === session.id && isPositioned && !middlewareData.hide?.referenceHidden;

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {visible && (
          <Shell
            key={`island-${session.id}`}
            controller={controller}
            floating={refs}
            shown={shown}
            above={above}
            left={Math.round(x ?? 0)}
            edge={edge}
          />
        )}
      </AnimatePresence>
    </MotionConfig>
  );
}

/**
 * One session's shell: its own element, size and measuring. The Island
 * leaving keeps its shell (and the size it had) through the exit while the
 * next session's opens beside it, so nothing here is shared between them.
 */
function Shell({
  controller,
  floating,
  shown,
  above,
  left,
  edge,
}: {
  controller: IslandController;
  floating: ReturnType<typeof useFloating>["refs"];
  shown: boolean;
  above: boolean;
  left: number;
  edge: CSSProperties;
}) {
  const { state } = controller;
  const reduce = useReducedMotion();
  // The shell's size lives in motion values: springs and instant jumps go
  // through the same values, so a jump can't be overwritten by a spring it
  // interrupted.
  const width = useMotionValue(0);
  const height = useMotionValue(0);
  const sizer = useRef<HTMLDivElement>(null);
  const shellSize = useRef<{ width: number; height: number } | null>(null);
  /** The kind of view last measured, to tell typing from a change of shape. */
  const measuredKind = useRef(state.kind);

  /**
   * The Island is itself the popover: it lives in the top layer (above every
   * z-index and the page's own dialogs) and its backdrop-filter can see the page.
   * The shell leaving unregisters only itself, never the one that just appeared.
   */
  const element = useRef<HTMLDivElement | null>(null);
  const setIsland = useCallback(
    (el: HTMLDivElement | null) => {
      if (el) {
        element.current = el;
        shellSize.current = null;
        floating.setFloating(el);
        // Open before anything measures: a closed popover is display:none and
        // its content measures 0×0.
        try {
          if (!el.matches(":popover-open")) el.showPopover();
        } catch {
          // No Popover API: fixed position and z-index still apply.
        }
      } else if (floating.floating.current === element.current) {
        floating.setFloating(null);
      }
    },
    [floating],
  );

  // Natural size of the current content. The shell opens at it, follows it
  // instantly while typing and springs to it otherwise; no React render per change.
  const measure = useEffectEvent(() => {
    const content = sizer.current;
    if (!content) return;
    const w = content.offsetWidth;
    const h = content.offsetHeight;
    const prev = shellSize.current;
    if (prev && prev.width === w && prev.height === h) return;
    shellSize.current = { width: w, height: h };
    // Candidates changing as you type are keyboard-driven and constant: the
    // shape snaps to fit. The spring is for shape changes the writer chose.
    // Reduced motion snaps the shape too.
    const typing = measuredKind.current === "candidates" && state.kind === "candidates";
    if (!prev || typing || reduce) {
      width.jump(w);
      height.jump(h);
    } else {
      animate(width, w, SHELL_SPRING);
      animate(height, h, SHELL_SPRING);
    }
  });
  // Synchronous: measured before paint on every render, so the shell never shows
  // a frame at the old size around new content.
  useLayoutEffect(() => {
    measure();
    measuredKind.current = state.kind;
  });
  useEffect(() => {
    const el = sizer.current;
    if (!el) return;
    const observer = new ResizeObserver(() => measure()); // fonts loading, the Composer growing
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <motion.div
      ref={setIsland}
      popover="manual"
      initial={{ opacity: 0, scale: state.kind === "candidates" ? 1 : 0.96 }}
      animate={{
        opacity: shown ? 1 : 0,
        scale: shown ? 1 : 0.96,
      }}
      exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12, ease: EASE_OUT } }}
      transition={{
        opacity: { duration: state.kind === "candidates" ? 0.1 : 0.16, ease: EASE_OUT },
        scale: { duration: 0.18, ease: EASE_OUT },
      }}
      style={{
        borderRadius: RADIUS,
        width,
        height,
        left,
        ...edge,
        transformOrigin: above ? "0% 100%" : "0% 0%",
      }}
      className={cn("island", state.kind === "message" && state.tone === "error" && "island-shake")}
      onMouseDown={(e) => {
        // Clicking the Island must not take focus from the Field (the Composer is the exception).
        if (!(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
      }}
      // The shadow root is open, so a page script can reach in and .click() a
      // Rewrite or fake ArrowUp to read the Instruction history. Only the
      // writer's own clicks and keys get past this point.
      onClickCapture={stopFake}
      onKeyDownCapture={stopFake}
      onPointerDownCapture={stopFake}
    >
      {/* Anchored to the edge nearest the text, so content unfurls away from it. */}
      <div ref={sizer} className={cn("absolute left-0 w-max", above ? "bottom-0" : "top-0")}>
        <AnimatePresence initial={false}>
          <Slot key={viewKey(state)} above={above}>
            <View controller={controller} />
          </Slot>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

/**
 * One view inside the shell. The moment it starts leaving it drops out of
 * layout (same render, unlike popLayout's post-commit pop), so the sizer only
 * ever measures the incoming view and the shell never springs toward a stack
 * of old and new content.
 */
function Slot({ above, children }: { above: boolean; children: ReactNode }) {
  const isPresent = useIsPresent();
  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.08, ease: EASE_OUT } }}
      transition={SWAP}
      // Invisible within its 80ms fade, but Motion removes it only once the
      // browser reports the fade finished, which Chromium can deliver ~600ms
      // late. Marked so anything reading the Island can skip it.
      data-leaving={isPresent ? undefined : ""}
      className={cn("w-max", !isPresent && cn("pointer-events-none absolute left-0", above ? "bottom-0" : "top-0"))}
    >
      {children}
    </motion.div>
  );
}

/**
 * States with nothing to show. The controller doesn't send them today, but an
 * empty Island would be a bare 8px pill, so it stays hidden instead.
 */
function isEmpty(state: IslandState): boolean {
  switch (state.kind) {
    case "candidates":
      return state.candidates.length === 0;
    case "learn":
      return !state.word;
    case "connect":
      return !state.reason;
    case "message":
      return !state.text;
    default:
      return false;
  }
}

/**
 * Memoised: when the shell re-renders only to move (scroll, resize), the
 * controller is the same object and the views are skipped.
 */
const View = memo(function View({ controller }: { controller: IslandController }) {
  const { state } = controller;
  switch (state.kind) {
    case "candidates":
      return <CandidatesView state={state} onPick={controller.pick} />;
    case "learn":
      return <LearnView word={state.word} learned={state.learned} onLearn={controller.learn} />;
    case "charging":
      return <ChargeView ms={state.ms} working={false} />;
    case "composer":
      return (
        <ComposerView
          state={state}
          history={controller.history}
          styles={controller.styles}
          styleId={controller.styleId}
          onCycleStyle={controller.cycleStyle}
          onChooseStyle={controller.setStyle}
          onStyleMenu={controller.styleMenu}
          onEditStyles={controller.openStyles}
          onSubmit={controller.submitInstruction}
          onCancel={controller.cancelComposer}
        />
      );
    case "generating":
    case "rewrites":
      return state.rewrites.length ? (
        <RewritesView
          rewrites={state.rewrites}
          chargeKey={controller.chargeKey}
          original={state.original}
          highlightChanges={controller.highlightChanges}
          highlight={state.kind === "rewrites" ? state.highlight : -1}
          applied={state.kind === "rewrites" ? state.applied : undefined}
          streaming={state.kind === "generating"}
          onPick={controller.applyRewrite}
          onRefine={controller.refine}
          onClose={controller.dismiss}
        />
      ) : (
        <ChargeView ms={0} working />
      );
    case "connect":
      return <ConnectView reason={state.reason} onOpen={controller.openSettings} />;
    case "message":
      return <MessageView text={state.text} tone={state.tone} />;
    default:
      return null;
  }
});

// ---------------------------------------------------------------------------

/** The blue pill's clip: a box from the row's top-left. */
const box = (left: number, width: number, top: number, height: number) =>
  `xywh(${left}px ${top}px ${width}px ${height}px round 999px)`;

/** Room kept clear of the chevrons when a Candidate is revealed, in pixels. */
const ARROW_ROOM = 68;

function CandidatesView({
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
  const [edges, setEdges] = useState({ overflow: false, left: false, right: false, rtl: false });

  // The pill is a clip of the blue copy, measured off the real buttons. False
  // while there is nothing laid out to measure (the popover not shown yet).
  const pin = useCallback(
    (glide: boolean) => {
      const item = rowRef.current?.children[active] as HTMLElement | undefined;
      const wrap = wrapRef.current;
      if (!item || !wrap?.offsetWidth) return false;
      const to = [item.offsetLeft, item.offsetWidth, item.offsetTop, item.offsetHeight];
      const key = to.join(" ");
      if (key !== target.current || !glide) {
        target.current = key;
        const values = [pillLeft, pillWidth, pillTop, pillHeight];
        // A new word grows or shrinks the pill from where it is now; a jump lands it.
        values.forEach((v, i) => (glide ? void animate(v, to[i], PICK_SPRING) : v.jump(to[i])));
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
    if (active < 0) {
      wasPicking.current = false;
      if (reduce) pillOpacity.jump(0);
      else void animate(pillOpacity, 0, { duration: 0.16, ease: EASE_OUT });
      return;
    }
    // Entering Pick Mode places the pill where it lands; only moves between Candidates glide.
    pin(wasPicking.current && !reduce);
  }, [active, state.candidates, pin, reduce, pillOpacity]);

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
          {completion ? (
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
              aria-label={state.candidates[0]?.kind === "snippet" ? "Snippets" : "Spelling suggestions"}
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

function LearnView({ word, learned, onLearn }: { word: string; learned: boolean; onLearn: () => void }) {
  return (
    // A very long word is cut in the middle of the pill; it is right there in the field.
    <div className="flex h-10 max-w-[min(420px,calc(100vw-32px))] items-center gap-2 pr-1.5 pl-3.5 text-[14px] whitespace-nowrap">
      {learned ? (
        <span className="flex min-w-0 font-medium">
          <span className="me-1 shrink-0">Learned</span>
          <span className="truncate text-primary">{word}</span>
        </span>
      ) : (
        <>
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
        </>
      )}
    </div>
  );
}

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

function ChargeView({ ms, working }: { ms: number; working: boolean }) {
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

function ComposerView({
  state,
  history,
  styles,
  styleId,
  onCycleStyle,
  onChooseStyle,
  onStyleMenu,
  onEditStyles,
  onSubmit,
  onCancel,
}: {
  state: Extract<IslandState, { kind: "composer" }>;
  history: string[];
  styles: { id: string; name: string }[];
  styleId: string | undefined;
  onCycleStyle: (delta: number) => void;
  onChooseStyle: (id: string) => void;
  onStyleMenu: (close: (() => void) | null) => void;
  onEditStyles: () => void;
  onSubmit: (instruction: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(state.draft);
  const style = styles.find((st) => st.id === styleId) ?? styles[0];
  const [historyIndex, setHistoryIndex] = useState(-1);
  const input = useRef<HTMLTextAreaElement>(null);
  // One sweep of the waiting pill's blue band as the Composer opens, then gone.
  // Not over Rewrites: refining them is the same session going on, not a start.
  const [sheen, setSheen] = useState(!state.refining);

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    const take = () => {
      if ((el.getRootNode() as ShadowRoot).activeElement === el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(el.value.length, el.value.length);
    };
    // When the Composer is the first view of a new Island, this runs before the
    // Island's popover is shown (child effects run before the parent's ref), and
    // a hidden popover can't take focus. Try again until it can, briefly: on
    // timers, not frames, since a reopened Island can wait a while for its first
    // frame and the writer's typing must land in the Composer meanwhile.
    let tries = 0;
    let id = 0;
    const attempt = () => {
      take();
      tries += 1;
      if ((el.getRootNode() as ShadowRoot).activeElement !== el && tries < 20) id = window.setTimeout(attempt, 16);
    };
    attempt();
    return () => window.clearTimeout(id);
  }, []);

  // Grow with the text, up to five lines. Measured again a frame later, once
  // the Island is laid out.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "0px";
      el.style.height = `${Math.min(Math.max(el.scrollHeight, 28), 112)}px`;
    };
    fit();
    const id = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(id);
  }, [draft]);

  return (
    <div className="relative flex w-[min(420px,calc(100vw-32px))] flex-col gap-1.5 p-2">
      {sheen && <span aria-hidden className="island-sheen island-sheen-once" onAnimationEnd={() => setSheen(false)} />}
      <textarea
        ref={input}
        rows={1}
        value={draft}
        placeholder={
          state.refining
            ? "How should these change?"
            : state.writing
              ? "What should it write?"
              : "Tell it what you want…"
        }
        aria-label="Instruction"
        onChange={(e) => {
          setDraft(e.target.value);
          setHistoryIndex(-1);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSubmit(draft);
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          } else if (e.key === "Tab" && styles.length > 1) {
            e.preventDefault();
            onCycleStyle(e.shiftKey ? -1 : 1);
          } else if (e.key === "ArrowUp" && (draft === "" || historyIndex >= 0) && history.length) {
            e.preventDefault();
            const next = Math.min(historyIndex + 1, history.length - 1);
            setHistoryIndex(next);
            setDraft(history[next]);
          } else if (e.key === "ArrowDown" && historyIndex >= 0) {
            e.preventDefault();
            const next = historyIndex - 1;
            setHistoryIndex(next);
            setDraft(next < 0 ? "" : history[next]);
          }
        }}
        className="block w-full resize-none bg-transparent px-1.5 py-1 text-[14px] leading-5 text-foreground outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center justify-between px-1.5 text-[12px] text-muted-foreground">
        {style && (
          <StyleChip
            style={style}
            styles={styles}
            input={input}
            onChoose={onChooseStyle}
            onOpenChange={onStyleMenu}
            onEdit={onEditStyles}
          />
        )}
        <span className="-mr-1 ml-auto flex items-center gap-0.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={() => onSubmit(draft)}
            disabled={state.writing && !draft.trim()}
            className={FOOTER_BUTTON}
          >
            <KeyCaps hotkey="Enter" capClassName={CAP} /> send
          </button>
          <button type="button" tabIndex={-1} onClick={onCancel} className={FOOTER_BUTTON}>
            <KeyCaps hotkey="Escape" capClassName={CAP} /> {state.refining ? "back" : "close"}
          </button>
        </span>
      </div>
    </div>
  );
}

/** Send and back/close: the key hint itself is the button. Pressing keeps focus in the Composer. */
const FOOTER_BUTTON =
  "flex items-center gap-1.5 rounded-md px-1 py-0.5 outline-none transition-[color,background-color] duration-150 enabled:hover:bg-foreground/[0.06] enabled:hover:text-foreground disabled:opacity-50";

/** The Composer's keycaps: flat, so they sit in the footer rather than on it. */
const CAP = "h-[18px] min-w-[18px] border-0 bg-foreground/[0.07] shadow-none dark:bg-white/[0.1]";

/**
 * The shadow root `ref` renders in. Motion's popLayout writes the rule that
 * takes a leaving element out of the layout into document.head unless told
 * otherwise, and a shadow root can't see document.head.
 */
function useShadowRootOf(ref: RefObject<Element | null>) {
  const [root, setRoot] = useState<ShadowRoot | undefined>(undefined);
  useLayoutEffect(() => {
    const node = ref.current?.getRootNode();
    if (node instanceof ShadowRoot) setRoot(node);
  }, [ref]);
  return root;
}

/**
 * The Style this request uses. A click opens the list of Styles; Tab moves to
 * the next one without it. The name slides up as it changes, so the switch
 * reads as one control turning.
 */
function StyleChip({
  style,
  styles,
  input,
  onChoose,
  onOpenChange,
  onEdit,
}: {
  style: { id: string; name: string };
  styles: { id: string; name: string }[];
  /** Where focus goes back to when the menu closes. */
  input: RefObject<HTMLTextAreaElement | null>;
  onChoose: (id: string) => void;
  /** Tells the Island the menu opened (and how to close it) or closed. */
  onOpenChange: (close: (() => void) | null) => void;
  onEdit: () => void;
}) {
  const reduce = useReducedMotion();
  const names = useRef<HTMLSpanElement>(null);
  const root = useShadowRootOf(names);
  /**
   * The menu's own top-layer box. The Island clips what overflows it and sits
   * in the top layer, above anything else on the page, so the menu opens in a
   * popover of its own, shown after the Island so it lands above it. It lives
   * beside the Island, not in it: placed inside, the menu would still measure
   * the Island's clipped box as the room it has.
   */
  const layer = useRef<HTMLDivElement>(null);
  const [home, setHome] = useState<Element | null>(null);
  useLayoutEffect(() => setHome(names.current?.closest(".island")?.parentElement ?? null), []);
  // Leaving with the menu open (the Composer sent or closed under it) closes it.
  const reportClosed = useEffectEvent(() => onOpenChange(null));
  useEffect(() => () => reportClosed(), []);
  const [open, setOpen] = useState(false);
  // More Styles below the list's edge: its last row fades rather than ending mid-letter.
  const list = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  const fade = () => {
    const el = list.current;
    if (el) setMore(el.scrollTop + el.clientHeight < el.scrollHeight - 1);
  };
  return (
    <DropdownMenu
      modal={false}
      open={open}
      onOpenChange={(open) => {
        setOpen(open);
        // Closed from outside (Esc goes to the Island first): back to the Composer's box.
        onOpenChange(open ? () => (setOpen(false), input.current?.focus({ preventScroll: true })) : null);
        const el = layer.current;
        if (!open || !el) return;
        try {
          if (el.matches(":popover-open")) el.hidePopover();
          el.showPopover();
        } catch {
          // No Popover API: the layer's z-index still applies.
        }
      }}
      onOpenChangeComplete={(open) => {
        if (open) return fade();
        try {
          layer.current?.hidePopover();
        } catch {
          // Already closed.
        }
      }}
    >
      <DropdownMenuTrigger
        render={<button type="button" tabIndex={-1} />}
        // The chip may cut the name; hovering shows it whole.
        title={styles.length > 1 ? `${style.name} (Tab for the next one)` : style.name}
        aria-label={`Style: ${style.name}`}
        data-style={style.name}
        className="flex min-w-0 items-center gap-1.5 rounded-md bg-foreground/[0.05] py-0.5 pr-1 pl-1.5 text-foreground/75 transition-[color,background-color] duration-150 outline-none hover:bg-foreground/[0.08] hover:text-foreground data-popup-open:bg-foreground/[0.08] data-popup-open:text-foreground"
      >
        <IconPalette className="size-3.5 shrink-0 opacity-80" stroke={1.75} />
        <span ref={names} className="relative grid max-w-[11rem] overflow-hidden">
          <AnimatePresence initial={false} mode="popLayout" root={root}>
            <motion.span
              key={style.name}
              initial={reduce ? { opacity: 0 } : { y: "70%", opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={reduce ? { opacity: 0 } : { y: "-70%", opacity: 0 }}
              transition={{ duration: 0.18, ease: EASE_OUT }}
              // One cell for both names, so the leaving one never adds a line.
              className="col-start-1 row-start-1 truncate font-medium whitespace-nowrap"
              // Each name keeps its own direction, so an English name on a
              // right-to-left page is cut at its end, not its start.
              dir="auto"
            >
              {style.name}
            </motion.span>
          </AnimatePresence>
        </span>
        <IconChevronDown className="size-3 shrink-0 opacity-60" stroke={2} />
      </DropdownMenuTrigger>
      {home && createPortal(<div ref={layer} popover="manual" className="pebble-layer" />, home)}
      <DropdownMenuContent
        container={layer}
        positionMethod="fixed"
        sideOffset={6}
        finalFocus={input}
        // Never wider than the screen; only the Styles scroll, so Edit Styles
        // stays in reach however many there are.
        className="flex max-w-[min(20rem,var(--available-width))] min-w-48 flex-col overflow-hidden"
      >
        <DropdownMenuRadioGroup
          ref={list}
          value={style.id}
          onValueChange={(id: string) => onChoose(id)}
          onScroll={fade}
          className={cn(
            "-m-1 min-h-0 overflow-y-auto p-1",
            more && "mask-[linear-gradient(to_bottom,black_calc(100%-2rem),transparent)]",
          )}
        >
          {styles.map((st) => (
            <DropdownMenuRadioItem key={st.id} value={st.id} closeOnClick>
              <span dir="auto" className="truncate">
                {st.name}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onEdit} className="text-muted-foreground">
          <IconPalette stroke={1.75} />
          Edit Styles
          {/* Leaves for the Styles page; in line with the Styles' check. */}
          <IconChevronRight stroke={1.75} className="ms-auto rtl:-scale-x-100" />
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function RewritesView({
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

function ConnectView({ reason, onOpen }: { reason: string; onOpen: () => void }) {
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

function MessageView({ text, tone }: { text: string; tone: "error" | "info" }): ReactNode {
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
