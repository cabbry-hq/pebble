import {
  autoUpdate,
  flip,
  hide,
  offset,
  platform,
  shift,
  useFloating,
  type VirtualElement,
} from "@floating-ui/react-dom";
import { IconArrowLeft, IconCheck, IconCopy, IconCursorText, IconReplace } from "@tabler/icons-react";
import { AnimatePresence, motion, MotionConfig, useIsPresent, useReducedMotion } from "motion/react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { ActionSwapIcon } from "@/components/motion/action-swap";
import { Loader } from "@/components/motion/loader";
import { SharedLayoutBg } from "@/components/motion/shared-layout-bg";
import { TextCascade } from "@/components/motion/text-cascade";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { diffWords } from "@/lib/diff";
import { chargeKeyLabel, KeyCaps } from "@/lib/keys";
import type { ChargeKey, WritingMode } from "@/lib/storage";
import type { Candidate } from "@/lib/words/engine";
import { cn } from "@/lib/utils";
import type { IslandState } from "./state";
import type { IslandController } from "./use-island";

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
const INSTANT = { duration: 0 } as const;
const EASE_OUT = [0.23, 1, 0.32, 1] as const;
/** Content swaps: a quick fade, no blur, so text never smears across a resize. */
const SWAP = { duration: 0.14, ease: EASE_OUT } as const;
/** The Rewrites highlight: a soft grey pill. */
const PICK_PILL = "rounded-full bg-foreground/[0.07] dark:bg-foreground/[0.11]";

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

export function Island({ controller }: { controller: IslandController }) {
  const { state, anchorTick } = controller;
  // Site on/off notices show even while the Island is turned off for this site.
  const visible = state.kind !== "hidden" && (controller.enabled || state.kind === "message");

  // A new session each time the Island appears: a fresh element, fresh size and
  // fresh placement, never the leftovers of the one that just faded out.
  const [session, setSession] = useState({ id: 0, visible: false });
  const [size, setSize] = useState<{ width: number; height: number } | null>(null);
  if (visible !== session.visible) {
    // React's "adjust state while rendering": the new session starts with no size,
    // so the shell opens at its content's size instead of springing from the last one.
    setSession({ id: visible ? session.id + 1 : session.id, visible });
    if (visible) setSize(null);
  }

  // Candidates changing as you type are keyboard-driven and constant: the shape
  // snaps to fit. The spring is for shape changes the writer chose.
  const prevKind = useRef(state.kind);
  const typing = prevKind.current === "candidates" && state.kind === "candidates";
  useEffect(() => {
    prevKind.current = state.kind;
  }, [state.kind]);

  const anchorRef = useRef(controller.anchor);
  anchorRef.current = controller.anchor;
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

  /**
   * The Island is itself the popover: it lives in the top layer (above every
   * z-index and the page's own dialogs) and its backdrop-filter can see the page.
   * One callback per session, so the previous Island finishing its exit can't
   * unregister the one that just appeared.
   */
  const sizer = useRef<HTMLDivElement>(null);
  const setIsland = useMemo(() => {
    let mine: HTMLElement | null = null;
    return (el: HTMLDivElement | null) => {
      if (el) {
        mine = el;
        // Open at the content's natural size (the sizer is attached before this
        // parent ref), so the first frame is already the right shape.
        const content = sizer.current;
        if (content) {
          el.style.width = `${content.offsetWidth}px`;
          el.style.height = `${content.offsetHeight}px`;
        }
        refs.setFloating(el);
        try {
          if (!el.matches(":popover-open")) el.showPopover();
        } catch {
          // No Popover API: fixed position and z-index still apply.
        }
      } else if (refs.floating.current === mine) {
        refs.setFloating(null);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one per session
  }, [refs, session.id]);

  // Natural size of the current content; the shell springs to it.
  const measure = useCallback(() => {
    const el = sizer.current;
    if (!el) return;
    const next = { width: el.offsetWidth, height: el.offsetHeight };
    setSize((prev) =>
      prev && prev.width === next.width && prev.height === next.height ? prev : next,
    );
  }, []);
  // Synchronous: measured before paint on every render, so the shell never shows
  // a frame at the old size around new content.
  useLayoutEffect(measure);
  useEffect(() => {
    const el = sizer.current;
    if (!el) return;
    const observer = new ResizeObserver(measure); // fonts loading, the Composer growing
    observer.observe(el);
    return () => observer.disconnect();
  }, [measure, session.id]);

  const anchor = controller.anchor();
  const above = placement.startsWith("top");
  // Pin the edge nearest the text, so growing never moves it: top edge below the
  // line, bottom edge above it.
  const edge = anchor
    ? above
      ? { bottom: Math.round(window.innerHeight - anchor.top + 8) }
      : { top: Math.round(anchor.top + anchor.height + 8) }
    : { top: -9999 };
  const shown = isPositioned && !middlewareData.hide?.referenceHidden;
  const resize = typing ? INSTANT : SHELL_SPRING;

  return (
    <MotionConfig reducedMotion="user">
      <AnimatePresence>
        {visible && (
          <motion.div
            key={`island-${session.id}`}
            ref={setIsland}
            popover="manual"
            initial={{ opacity: 0, scale: state.kind === "candidates" ? 1 : 0.96 }}
            animate={{
              opacity: shown ? 1 : 0,
              scale: shown ? 1 : 0.96,
              ...(size ? { width: size.width, height: size.height } : {}),
            }}
            exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.12, ease: EASE_OUT } }}
            transition={{
              width: resize,
              height: resize,
              opacity: { duration: state.kind === "candidates" ? 0.1 : 0.16, ease: EASE_OUT },
              scale: { duration: 0.18, ease: EASE_OUT },
            }}
            style={{
              borderRadius: RADIUS,
              left: Math.round(x ?? 0),
              ...edge,
              transformOrigin: above ? "0% 100%" : "0% 0%",
            }}
            className={cn(
              "island",
              state.kind === "message" && state.tone === "error" && "island-shake",
            )}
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
            <div ref={sizer} className={cn("left-0 absolute w-max", above ? "bottom-0" : "top-0")}>
              <AnimatePresence initial={false}>
                <Slot key={viewKey(state)} above={above}>
                  <View controller={controller} />
                </Slot>
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </MotionConfig>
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
      className={cn(
        "w-max",
        !isPresent && cn("left-0 absolute pointer-events-none", above ? "bottom-0" : "top-0"),
      )}
    >
      {children}
    </motion.div>
  );
}

function View({ controller }: { controller: IslandController }) {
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
          streaming={state.kind === "generating"}
          onPick={controller.applyRewrite}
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
}

// ---------------------------------------------------------------------------

function CandidatesView({
  state,
  onPick,
}: {
  state: Extract<IslandState, { kind: "candidates" }>;
  onPick: (i: number) => void;
}) {
  const typed = state.word.word.toLowerCase();
  const active = state.picking ? state.highlight : -1;
  const reduce = useReducedMotion();
  const wrapRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const wasPicking = useRef(false);
  const [clip, setClip] = useState<{ value: string; glide: boolean } | null>(null);

  // The pill is a clip of the blue copy, measured off the real buttons.
  useLayoutEffect(() => {
    const item = active >= 0 ? (rowRef.current?.children[active] as HTMLElement | undefined) : undefined;
    const wrap = wrapRef.current;
    if (!item || !wrap) {
      wasPicking.current = false;
      return;
    }
    const top = item.offsetTop;
    const left = item.offsetLeft;
    const right = wrap.offsetWidth - left - item.offsetWidth;
    const bottom = wrap.offsetHeight - top - item.offsetHeight;
    // Entering Pick Mode places the pill where it lands; only moves between Candidates glide.
    setClip({ value: `inset(${top}px ${right}px ${bottom}px ${left}px round 999px)`, glide: wasPicking.current });
    wasPicking.current = true;
  }, [active, state.candidates]);

  const label = (c: Candidate, i: number, onBlue: boolean) => {
    const completion = c.kind === "completion" && c.word.toLowerCase().startsWith(typed);
    // One line box for both, so the number sits on the word's baseline.
    return (
      <span className="flex items-baseline gap-1.5 leading-none">
        <span className={cn("tabular-nums text-[11px] leading-none", onBlue ? "text-white/80" : "text-muted-foreground/75")}>
          {i + 1}
        </span>
        <span className="text-[16px] leading-none">
          {completion ? (
            <>
              <span className={onBlue ? "text-white/70" : "text-muted-foreground"}>
                {c.word.slice(0, typed.length)}
              </span>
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
  const showing = active >= 0 && clip !== null;
  return (
    <div role="listbox" aria-label="Spelling suggestions" className="flex items-center px-1 h-11">
      <div ref={wrapRef} className="relative">
        <div ref={rowRef} className="flex items-center gap-0.5">
          {state.candidates.map((c, i) => (
            <button
              key={c.word}
              type="button"
              role="option"
              aria-selected={i === active}
              onClick={() => onPick(i)}
              className={cn(
                item,
                "outline-none text-foreground transition-[background-color] duration-150",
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
          aria-hidden
          className="pointer-events-none absolute inset-0 flex items-center gap-0.5 bg-primary text-white"
          initial={false}
          animate={{
            opacity: showing ? 1 : 0,
            clipPath: clip?.value ?? "inset(0px 0px 0px 0px round 999px)",
          }}
          transition={{
            opacity: { duration: 0.16, ease: EASE_OUT },
            clipPath: clip?.glide && !reduce ? PICK_SPRING : INSTANT,
          }}
        >
          {state.candidates.map((c, i) => (
            <span key={c.word} className={item}>
              {label(c, i, true)}
            </span>
          ))}
        </motion.div>
      </div>
    </div>
  );
}

function LearnView({
  word,
  learned,
  onLearn,
}: {
  word: string;
  learned: boolean;
  onLearn: () => void;
}) {
  return (
    <div className="flex items-center gap-2 pr-1.5 pl-3.5 h-10 text-[14px] whitespace-nowrap">
      {learned ? (
        <span className="font-medium">
          Learned <span className="text-primary">{word}</span>
        </span>
      ) : (
        <>
          <span>
            Learn <span className="font-semibold">{word}</span>?
          </span>
          <button
            type="button"
            onClick={onLearn}
            className="flex items-center gap-1.5 bg-primary px-2.5 rounded-[12px] h-7 font-medium text-[13px] text-primary-foreground"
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
const WAITING = [
  "Rewriting",
  "Reading it",
  "Finding words",
  "Polishing",
  "Nearly there",
  "Still writing",
];
const WAITING_STEP_MS = 5000;

function ChargeView({ ms, working }: { ms: number; working: boolean }) {
  const [full, setFull] = useState(false);
  const [step, setStep] = useState(0);
  useLayoutEffect(() => {
    // Start from empty for one frame, then let the compositor run the fill.
    const id = requestAnimationFrame(() => setFull(true));
    return () => cancelAnimationFrame(id);
  }, []);
  useEffect(() => {
    if (!working) return;
    // Cycle through the messages once, then stay on the last.
    const id = window.setInterval(
      () => setStep((n) => Math.min(n + 1, WAITING.length - 1)),
      WAITING_STEP_MS,
    );
    return () => window.clearInterval(id);
  }, [working]);
  return (
    // Fixed width: holding and waiting are the same pill, only the words change.
    <div className="relative flex items-center gap-2.5 pr-4 pl-3.5 w-[172px] h-10">
      {/* A rounded clip that opens left to right: the fill's leading edge stays a pill. */}
      <span
        aria-hidden
        className="absolute inset-0 bg-primary/15 dark:bg-primary/30 charge-fill"
        style={{
          clipPath: `inset(0 ${full || working ? 0 : 100}% 0 0 round 999px)`,
          opacity: working ? 0 : 1,
          transitionDuration: working ? "0ms, 220ms" : full ? `${ms}ms, 0ms` : "0ms",
        }}
      />
      {/* While waiting: a soft blue band sweeps across the pill (transform only). */}
      {working && <span aria-hidden className="island-sheen" />}
      <span className="relative flex justify-center items-center size-4 text-primary">
        {/* Not initial={false}: that is inherited by the Loader inside and would stop
            its endless morph loop from ever starting when the pill opens already
            waiting (sent from the Composer). This presence also shields it from
            the Island's own initial={false}. */}
        <AnimatePresence mode="popLayout">
          {working ? (
            <motion.span
              key="loader"
              className="flex"
              initial={{ opacity: 0, scale: 0.5 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={SWAP}
            >
              <Loader
                variant="morph"
                size={16}
                speed={0.6}
                label="Rewriting"
                className="text-primary"
              />
            </motion.span>
          ) : (
            <motion.span
              key="dot"
              aria-hidden
              className="bg-primary rounded-full size-2"
              exit={{ opacity: 0, scale: 1.6, transition: SWAP }}
            />
          )}
        </AnimatePresence>
      </span>
      <TextCascade
        text={working ? WAITING[step]! : "Keep holding"}
        className="relative font-medium text-[13px] text-foreground/85 tracking-[0.01em]"
      />
    </div>
  );
}

function ComposerView({
  state,
  history,
  onSubmit,
  onCancel,
}: {
  state: Extract<IslandState, { kind: "composer" }>;
  history: string[];
  onSubmit: (instruction: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(state.draft);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const input = useRef<HTMLTextAreaElement>(null);
  // One sweep of the waiting pill's blue band as the Composer opens, then gone.
  const [sheen, setSheen] = useState(true);

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    const take = () => {
      if ((el.getRootNode() as ShadowRoot).activeElement === el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(el.value.length, el.value.length);
    };
    take();
    // When the Composer is the first view of a new Island, this runs before the
    // Island's popover is shown (child effects run before the parent's ref), and
    // a hidden popover can't take focus. Try again once it is on screen.
    const id = requestAnimationFrame(take);
    return () => cancelAnimationFrame(id);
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
        <div className="relative flex flex-col gap-1.5 p-2 w-[min(420px,calc(100vw-32px))]">
      {sheen && <span aria-hidden className="island-sheen island-sheen-once" onAnimationEnd={() => setSheen(false)} />}
      <textarea
        ref={input}
        rows={1}
        value={draft}
        placeholder={
          state.refining ? "How should these change?" : state.writing ? "What should it write?" : "Tell it what you want…"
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
          } else if (e.key === "ArrowUp" && (draft === "" || historyIndex >= 0) && history.length) {
            e.preventDefault();
            const next = Math.min(historyIndex + 1, history.length - 1);
            setHistoryIndex(next);
            setDraft(history[next]!);
          } else if (e.key === "ArrowDown" && historyIndex >= 0) {
            e.preventDefault();
            const next = historyIndex - 1;
            setHistoryIndex(next);
            setDraft(next < 0 ? "" : history[next]!);
          }
        }}
        className="block bg-transparent px-1.5 py-1 outline-none w-full text-[14px] text-foreground placeholder:text-muted-foreground leading-5 resize-none"
      />
      <div className="flex justify-between items-center px-1.5 text-[12px] text-muted-foreground">
        {/* {!state.refining && <span>Adds to your system prompt</span>} */}
        {state.refining && (
          <button
            type="button"
            onClick={onCancel}
            className="-ml-1 flex items-center gap-1 rounded-md px-1 py-0.5 text-foreground/70 transition-[color,background-color] duration-150 hover:bg-foreground/[0.06] hover:text-foreground"
          >
            <IconArrowLeft className="size-3.5" stroke={2} />
            Back to {state.refining.length === 1 ? "rewrite" : "rewrites"}
          </button>
        )}
        <span className="flex items-center gap-1.5 ml-auto">
          <KeyCaps hotkey="Enter" /> send
          <KeyCaps hotkey="Escape" className="ml-1.5" /> {state.refining ? "back" : "close"}
        </span>
      </div>
    </div>
  );
}

function RewritesView({
  rewrites,
  chargeKey,
  original,
  highlightChanges,
  highlight,
  streaming,
  onPick,
}: {
  rewrites: string[];
  chargeKey: ChargeKey;
  original: string;
  highlightChanges: boolean;
  highlight: number;
  streaming: boolean;
  onPick: (i: number, mode?: WritingMode, linger?: number) => Promise<boolean>;
}) {
  return (
    <div
      role="listbox"
      aria-label="Rewrites"
      aria-busy={streaming}
      className="flex flex-col p-1.5 w-[min(520px,calc(100vw-32px))]"
    >
      <div className="max-h-[min(52vh,420px)] overflow-y-auto overscroll-contain">
        <SharedLayoutBg
          inset={0}
          fade="opacity"
          activeKey={highlight >= 0 ? String(highlight) : null}
          className="gap-0.5"
          pillClassName={cn(PICK_PILL, "rounded-[16px]")}
        >
          {rewrites.map((text, i) => {
            const active = i === highlight;
            const last = streaming && i === rewrites.length - 1;
            return (
              // The action buttons sit beside the option, not inside it: a
              // button can't hold another button.
              <div key={String(i)} role="none" className="group/row">
                <button
                  type="button"
                  role="option"
                  aria-selected={active}
                  onClick={() => !streaming && void onPick(i)}
                  className="flex py-2.5 pr-[104px] pl-3 rounded-[16px] outline-none w-full text-left"
                >
                  <span className="flex items-baseline gap-2.5">
                    <span
                      className={cn(
                        "w-3 tabular-nums text-[12px] shrink-0",
                        TEXT_FADE,
                        active ? "font-medium text-foreground" : "text-muted-foreground/70",
                      )}
                    >
                      {i + 1}
                    </span>
                    <span className="flex-1 min-w-0 text-[14px] break-words leading-[1.5] whitespace-pre-wrap">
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
        </SharedLayoutBg>
      </div>
      <div className="flex items-center gap-1.5 px-3 pt-1.5 pb-1 text-[12px] text-muted-foreground">
        <KbdGroup>
          <Kbd>{rewrites.length > 1 ? `1–${rewrites.length}` : "1"}</Kbd>
          <KeyCaps hotkey="Enter" />
        </KbdGroup>
        <span>apply</span>
        <span className="flex items-center gap-1.5 ml-auto">
          {streaming ? (
            <>
              {/* Own presence: keeps the morph loop running even if this view is the first shown. */}
              <AnimatePresence>
                <Loader key="writing" variant="morph" size={12} speed={0.6} label="Writing" className="text-primary" />
              </AnimatePresence>{" "}
              Writing…
            </>
          ) : (
            <>
              Type or press <Kbd>{chargeKeyLabel(chargeKey)}</Kbd> to refine
            </>
          )}
        </span>
      </div>
    </div>
  );
}

/** How long a button's check shows before the Island closes. */
const CLOSE_AFTER_MS = 520;

const ROW_ACTIONS: { mode: WritingMode; label: string; name: (n: number) => string; icon: ReactNode }[] = [
  { mode: "replace", label: "Replace", name: (n) => `Replace with Rewrite ${n}`, icon: <IconReplace size={16} stroke={1.75} /> },
  { mode: "insert", label: "Insert at cursor", name: (n) => `Insert Rewrite ${n} at the cursor`, icon: <IconCursorText size={16} stroke={1.75} /> },
  { mode: "copy", label: "Copy", name: (n) => `Copy Rewrite ${n}`, icon: <IconCopy size={16} stroke={1.75} /> },
];

/**
 * Replace, Insert and Copy for one Rewrite, whatever the Writing setting says.
 * They show on row hover; the pressed one rolls to a check, then the Island
 * closes. A note (page blocked copying) replaces the list instead.
 */
function RowActions({ n, onAct }: { n: number; onAct: (mode: WritingMode) => Promise<boolean> }) {
  const [done, setDone] = useState<WritingMode | null>(null);
  return (
    <div
      className={cn(
        "top-[7px] right-2 absolute flex gap-0.5",
        "group-hover/row:opacity-100 group-hover/row:scale-100 focus-within:opacity-100 focus-within:scale-100",
        "transition-[opacity,scale] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] origin-right",
        // The check stays up for its moment even after the pointer leaves.
        done ? "opacity-100 scale-100" : "opacity-0 scale-95",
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
            "place-items-center grid rounded-full outline-none size-7 text-muted-foreground",
            "hover:bg-foreground/[0.07] dark:hover:bg-foreground/[0.11] hover:text-foreground focus-visible:text-foreground",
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
          <mark
            key={i}
            className="bg-primary/[0.13] dark:bg-primary/[0.3] px-px rounded-[4px] text-inherit"
          >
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
    <div className="flex items-center gap-3 pr-1.5 pl-3.5 h-10 text-[14px] whitespace-nowrap">
      <span>{reason}</span>
      <button
        type="button"
        onClick={onOpen}
        className="bg-primary px-2.5 rounded-[12px] h-7 font-medium text-[13px] text-primary-foreground"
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
      className="flex items-center gap-2 px-3.5 max-w-[min(420px,calc(100vw-32px))] h-9 font-medium text-[13px]"
    >
      {tone === "error" && (
        <span aria-hidden className="bg-destructive rounded-full size-1.5 shrink-0" />
      )}
      <span className="truncate">{text}</span>
    </div>
  );
}
