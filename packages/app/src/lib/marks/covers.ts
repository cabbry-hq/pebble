import { drawnField } from "@/lib/field/drawn";
import type { Box } from "./region";

/** Points along a Mark's line are hit-tested at most this far apart. */
const STEP = 16;

/**
 * The page's own UI over a Field's text: a menu, a popup, a floating toolbar
 * (Google Docs' comment and emoji pill, which floats over the lines when the
 * page is narrow), a sticky header the text scrolled under. The Marks are in
 * the top layer, above everything the page draws, so without this they'd
 * paint over it; the layer cuts these out instead, as Grammarly hides its
 * underlines under a site's UI.
 *
 * Found by asking the page what a click would land on at points along each
 * Mark (`boxes`, in the viewport) inside `room`, the part of the Field the
 * layer shows. A point is covered when that is neither the Field's text nor
 * something around the Field (its padding, the page behind it). What's
 * returned is the floating box around what was hit: its nearest positioned
 * ancestor, so the whole pill is cut out, not one button. Elements that let
 * clicks through (`pointer-events: none`) aren't seen.
 */
export function findCovers(field: HTMLElement, boxes: Box[], room: Box, own: Element): Element[] {
  const root = field.getRootNode() as Document | ShadowRoot;
  if (!("elementFromPoint" in root)) return [];
  const found: Element[] = [];
  const rects: DOMRect[] = [];
  const skip = (x: number, y: number) =>
    x < room.left ||
    y < room.top ||
    x > room.left + room.width ||
    y > room.top + room.height ||
    rects.some((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
  for (const b of boxes) {
    const n = Math.max(2, Math.ceil(b.width / STEP) + 1);
    // Through the middle of the word and just above its underline.
    for (const y of [b.top + b.height / 2, b.top + b.height - 1]) {
      for (let i = 0; i < n; i++) {
        const x = b.left + 1 + ((b.width - 2) * i) / (n - 1);
        if (skip(x, y)) continue;
        const hit = root.elementFromPoint(x, y);
        if (!hit || !covering(hit, field, own)) continue;
        const cover = floatingBox(hit, field);
        if (found.includes(cover)) continue;
        found.push(cover);
        rects.push(cover.getBoundingClientRect());
      }
    }
  }
  return found;
}

/** Whether `hit`, the topmost element at a point on the Field's text, is the page's UI over that text. */
function covering(hit: Element, field: HTMLElement, own: Element): boolean {
  // Pebble's own Island, which paints above the Marks anyway.
  if (hit === own) return false;
  // Around the Field, not over it: the point is off its text box (the layer clips to that).
  if (holds(hit, field)) return false;
  // A Field the page draws itself says which of its elements are the drawing.
  const drawn = drawnField(field);
  if (drawn?.drawsAt) return !drawn.drawsAt(hit);
  return !holds(field, hit);
}

/**
 * The box `hit` floats in: its nearest positioned ancestor short of the
 * Field's own, else itself. Never a box that lets clicks through, such as a
 * full-page layer a page puts its menus in: that would cut out every Mark.
 */
function floatingBox(hit: Element, field: HTMLElement): Element {
  for (let n: Element | null = hit; n && !holds(n, field); n = n.parentElement) {
    const { position, pointerEvents } = getComputedStyle(n);
    if (pointerEvents === "none") break;
    if (position === "absolute" || position === "fixed" || position === "sticky") return n;
  }
  return hit;
}

/** Whether `outer` is `inner` or holds it, through shadow roots. */
function holds(outer: Node, inner: Node): boolean {
  for (let n: Node | null = inner; n; n = n.parentNode ?? (n instanceof ShadowRoot ? n.host : null))
    if (n === outer) return true;
  return false;
}
