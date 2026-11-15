import { useFloating } from "@floating-ui/react-dom";
import { animate, AnimatePresence, motion, useIsPresent, useMotionValue, useReducedMotion } from "motion/react";
import { memo, useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import { EASE_OUT, RADIUS, SHELL_SPRING, SWAP, stopFake } from "./look";
import { shellTarget, useGlide, type Edge } from "./move";
import type { IslandState } from "./state";
import type { IslandController } from "./use-island";
import { CandidatesView } from "./views/CandidatesView";
import { ChargeView } from "./views/ChargeView";
import { ComposerView } from "./views/ComposerView";
import { ConnectView, LearnView, MessageView } from "./views/notes";
import { RewritesView } from "./views/RewritesView";

/** Each shape gets one key so content crossfades only when the shape really changes. */
function viewKey(state: IslandState): string {
  if (state.kind === "generating" || state.kind === "rewrites") {
    return state.rewrites.length ? "rewrites" : "charge";
  }
  // Charging and waiting are one shape (see ChargeView).
  return state.kind === "charging" ? "charge" : state.kind;
}

/**
 * One session's shell: its own element, size and measuring. The Island
 * leaving keeps its shell (and the size it had) through the exit while the
 * next session's opens beside it, so nothing here is shared between them.
 */
export function Shell({
  controller,
  floating,
  shown,
  above,
  left,
  edge,
  place,
}: {
  controller: IslandController;
  floating: ReturnType<typeof useFloating>["refs"];
  shown: boolean;
  above: boolean;
  left: number;
  edge: Edge;
  /** Places the Island again, for its new size. */
  place: () => void;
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
    if (element.current) shellTarget.set(element.current, shellSize.current);
    // Candidates changing as you type are keyboard-driven and constant: the
    // shape snaps to fit. The spring is for shape changes the writer chose.
    // Reduced motion snaps the shape too.
    const typing = measuredKind.current === "candidates" && state.kind === "candidates";
    if (!prev || typing || reduce) {
      width.jump(w);
      height.jump(h);
    } else {
      const spring = animate(width, w, SHELL_SPRING);
      animate(height, h, SHELL_SPRING);
      // If the new size no longer fits where the Island is, it glides to where it does.
      arm(spring.startTime);
    }
    place();
  });
  // Synchronous: measured before paint on every render, so the shell never shows
  // a frame at the old size around new content.
  useLayoutEffect(() => {
    measure();
    measuredKind.current = state.kind;
  });
  // After measure: a placement that answers a new size sees the glide armed.
  const arm = useGlide({ element, left, edge, shown, height });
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
