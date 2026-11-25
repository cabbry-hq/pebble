import { useLayoutEffect, useState, type RefObject, type SyntheticEvent } from "react";

/** A long Snippet name, cut so the preview of what it types keeps its room. */
export function shortName(name: string, max = 12): string {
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
export const SHELL_SPRING = { type: "spring", duration: 0.45, bounce: 0.16 } as const;
export const RADIUS = 22;
export const EASE_OUT = [0.23, 1, 0.32, 1] as const;
/** Content swaps: a quick fade, no blur, so text never smears across a resize. */
export const SWAP = { duration: 0.14, ease: EASE_OUT } as const;
/** The Rewrites highlight: a soft grey pill. */
export const PICK_FILL = "bg-foreground/[0.07] dark:bg-foreground/[0.11]";

/** The blue Pick pill gliding between Candidates. */
export const PICK_SPRING = { type: "spring", visualDuration: 0.3, bounce: 0.12 } as const;

export const TEXT_FADE = "transition-[color] duration-[240ms] ease-[cubic-bezier(0.23,1,0.32,1)]";

/** Drop events a script dispatched, before any of the Island's handlers see them. */
export function stopFake(e: SyntheticEvent) {
  if (!e.nativeEvent.isTrusted) e.stopPropagation();
}
/** Send and back/close: the key hint itself is the button. Pressing keeps focus in the Composer. */
export const FOOTER_BUTTON =
  "flex items-center gap-1.5 rounded-md px-1 py-0.5 outline-none transition-[color,background-color] duration-150 enabled:hover:bg-foreground/[0.06] enabled:hover:text-foreground disabled:opacity-50";

/** The Composer's keycaps: flat, so they sit in the footer rather than on it. */
export const CAP = "h-[18px] min-w-[18px] border-0 bg-foreground/[0.07] shadow-none dark:bg-white/[0.1]";

/**
 * The shadow root `ref` renders in. Motion's popLayout writes the rule that
 * takes a leaving element out of the layout into document.head unless told
 * otherwise, and a shadow root can't see document.head.
 */
export function useShadowRootOf(ref: RefObject<Element | null>) {
  const [root, setRoot] = useState<ShadowRoot | undefined>(undefined);
  useLayoutEffect(() => {
    const node = ref.current?.getRootNode();
    if (node instanceof ShadowRoot) setRoot(node);
  }, [ref]);
  return root;
}
