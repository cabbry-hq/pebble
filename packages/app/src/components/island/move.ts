import { animate, useMotionValue, type MotionValue } from "motion/react";
import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { SHELL_SPRING } from "./look";

/** The shell's edge nearest the text: its top below the line, or its bottom above it. */
export type Edge = { top: number } | { bottom: number };

/**
 * The size each shell is springing toward. Placement reads this rather than
 * the shell's size on screen, so the Island takes its new place (flipped
 * above the line, shifted off the window's edge) the moment it starts to
 * grow, not halfway through the spring when its moving edge crosses the window's.
 */
export const shellTarget = new WeakMap<Element, { width: number; height: number }>();

interface Place {
  left: number;
  edge: Edge;
  viewport: number;
}

/** The shell's top in the viewport at a given height: an above-the-line shell grows up from its bottom. */
function topOf({ edge, viewport }: Place, height: number): number {
  return "top" in edge ? edge.top : viewport - edge.bottom - height;
}

/**
 * Glides the shell from where it is on screen to a new place, when a change of
 * size moved it there. Everything else that moves it (the caret, a scroll, a
 * resize) follows instantly, carrying any glide still under way with it; the
 * first placement and typing never glide.
 *
 * The glide is a translate that springs to zero with the shell's own size
 * spring, so the move and the growth are one motion: pinned to a window's edge,
 * the far side of the shell stays put while it grows. It is the CSS `translate`
 * property, composited like a transform but apart from the `transform` Motion
 * builds for the shell's scale on the way in and out.
 */
export function useGlide({
  element,
  left,
  edge,
  shown,
  height,
}: {
  element: RefObject<HTMLElement | null>;
  left: number;
  edge: Edge;
  shown: boolean;
  height: MotionValue<number>;
}) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  // Written straight to the element as the offsets change, and so in the same
  // frame as a jump: a motion template recombines a frame late, which drew the
  // shell at its new place without the offset for a frame.
  useEffect(() => {
    const write = () => {
      if (element.current) element.current.style.translate = `${x.get()}px ${y.get()}px`;
    };
    const stops = [x.on("change", write), y.on("change", write)];
    return () => stops.forEach((stop) => stop());
  }, [element, x, y]);
  /** When the size spring that armed the glide started, or false. */
  const armed = useRef<number | null | false>(false);
  const last = useRef<Place | null>(null);

  const top = "top" in edge ? edge.top : undefined;
  const bottom = "bottom" in edge ? edge.bottom : undefined;
  useLayoutEffect(() => {
    const now: Place = {
      left,
      edge: top === undefined ? { bottom: bottom ?? 0 } : { top },
      viewport: window.innerHeight,
    };
    const was = last.current;
    // A session's first placement, and the one after it was hidden behind a scroll, just appear.
    last.current = shown ? now : null;
    if (!was) return;
    // Unarmed, a move follows the anchor instantly, offset and all. But a
    // scroll or resize that flips the Island while it glides would snap it
    // across the line: that flip glides from where it is drawn instead.
    const flipped = "top" in was.edge !== "top" in now.edge;
    if (armed.current === false && !(flipped && (x.isAnimating() || y.isAnimating()))) return;
    // The height hasn't taken its first spring step yet: both places at the size on screen.
    const h = height.get();
    const dx = was.left - now.left;
    const dy = topOf(was, h) - topOf(now, h);
    if (!dx && !dy) return;
    const startTime = armed.current || undefined;
    glide(x, dx, startTime);
    glide(y, dy, startTime);
  }, [left, top, bottom, shown, height, x, y]);

  /**
   * The shell has started springing to a new size: the placement that answers
   * it, later in this frame, glides. Disarmed by the next frame, so a caret
   * move after it doesn't.
   */
  const arm = useCallback((sizeStart: number | null) => {
    const wasArmed = armed.current !== false;
    armed.current = sizeStart;
    if (wasArmed) return;
    requestAnimationFrame(() => {
      armed.current = false;
    });
  }, []);

  return arm;
}

/**
 * Start a glide from where the shell is drawn now: the new offset adds the
 * jump in place to what is left of any glide under way, and keeps its speed.
 * It starts when the size spring did, a few milliseconds of placing earlier,
 * so the two stay frame for frame together (Motion ignores a start over 40ms old).
 */
function glide(offset: MotionValue<number>, by: number, startTime: number | undefined) {
  if (!by) return;
  const velocity = offset.getVelocity();
  offset.jump(offset.get() + by);
  animate(offset, 0, { ...SHELL_SPRING, velocity, startTime });
}
