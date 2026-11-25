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
import { AnimatePresence, MotionConfig } from "motion/react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { shellTarget, type Edge } from "./move";
import { Shell } from "./Shell";
import type { IslandState } from "./state";
import type { IslandController } from "./use-island";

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

/**
 * The Island is a fixed, top-layer element: always measured against the
 * viewport, and at the size it is springing toward (see shellTarget).
 */
const islandPlatform = {
  ...platform,
  getOffsetParent: () => window,
  getDimensions: (element: Element) => shellTarget.get(element) ?? platform.getDimensions(element),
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
    platform: islandPlatform,
    // The shell places itself again whenever it measures a new size; its
    // springing in between doesn't move it.
    whileElementsMounted: (ref, floating, upd) =>
      autoUpdate(ref, floating, upd, {
        ancestorScroll: false,
        ancestorResize: false,
        elementResize: false,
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
  const edge: Edge = box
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
            place={update}
          />
        )}
      </AnimatePresence>
    </MotionConfig>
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
