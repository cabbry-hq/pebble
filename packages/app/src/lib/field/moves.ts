/** An element clipped out of sight is looked at again this often: nothing tells when it comes back. */
const CLIPPED_RETRY_MS = 1000;

/**
 * Call `onMove` whenever `el` moves in the viewport, for whatever reason:
 * something put above it (an attachment, a banner), a sibling growing, an
 * ancestor's margin, transform or animation, a sticky box, a side panel. No
 * event says so, and its size may not change; scrolling moves it too.
 *
 * Floating UI's `layoutShift` technique (its `observeMove`): an
 * IntersectionObserver whose root is shrunk, by rootMargin, to the element's
 * own box. The element fills that root exactly, so any move changes how much
 * of it is inside and crosses the threshold. Each time it fires, the root is
 * shrunk again to where the element is now. The browser does the watching,
 * during its own rendering: no polling, nothing at all while nothing moves.
 *
 * `onMove` may be called more than once for one move: coalesce it. Returns a stop.
 */
export function watchMoves(el: Element, onMove: () => void): () => void {
  const doc = el.ownerDocument;
  const root = doc.documentElement;
  let io: IntersectionObserver | null = null;
  let retry: number | undefined;

  const cleanup = () => {
    window.clearTimeout(retry);
    io?.disconnect();
    io = null;
  };

  /** Shrink the root to where `el` is now; `threshold` is how much of it shows there (less when an ancestor clips it). */
  const arm = (moved: boolean, threshold = 1) => {
    cleanup();
    const rect = el.getBoundingClientRect();
    if (moved) onMove();
    // Nothing to fit a root to; a ResizeObserver arms it again once it has a size.
    if (!rect.width || !rect.height) return;
    const top = Math.floor(rect.top);
    const right = Math.floor(root.clientWidth - rect.right);
    const bottom = Math.floor(root.clientHeight - rect.bottom);
    const left = Math.floor(rect.left);
    let first = true;
    const seen = (entries: IntersectionObserverEntry[]) => {
      const ratio = entries[entries.length - 1].intersectionRatio;
      // The entry is a snapshot: the element may have moved again since (a move over several frames).
      if (!sameRect(rect, el.getBoundingClientRect())) return arm(true);
      if (ratio !== threshold) {
        if (!first) return arm(true);
        // Clipped in place (scrolled out of its box): look again later, not in a loop.
        if (!ratio) retry = window.setTimeout(() => arm(true, 1e-7), CLIPPED_RETRY_MS);
        // Partly clipped: how much shows now is the line any move crosses.
        else arm(false, ratio);
      }
      first = false;
    };
    const options = {
      rootMargin: `${-top}px ${-right}px ${-bottom}px ${-left}px`,
      threshold: Math.max(0, Math.min(1, threshold)) || 1,
    };
    try {
      // The document as root, so the rootMargin applies in a frame too.
      io = new IntersectionObserver(seen, { ...options, root: doc });
    } catch {
      io = new IntersectionObserver(seen, options);
    }
    io.observe(el);
  };

  // The viewport's size is part of the root: fit it again. (A resize moves things; whoever
  // listens for resizing places again, so this doesn't say so.)
  const win = doc.defaultView ?? window;
  const onResize = () => arm(false);
  win.addEventListener("resize", onResize);
  // A new size: the root fits the old one, and the corner may have moved with it (a box
  // pinned at its bottom grows upward). Its first call only reports the size it has.
  let observed = false;
  const sized = new ResizeObserver(() => {
    if (observed) arm(true);
    observed = true;
  });
  sized.observe(el);
  arm(false);
  return () => {
    win.removeEventListener("resize", onResize);
    sized.disconnect();
    cleanup();
  };
}

const sameRect = (a: DOMRect, b: DOMRect) => a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
