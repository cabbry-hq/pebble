import type { FieldBox } from "@/lib/field/caret";
import { watchMoves } from "@/lib/field/moves";
import type { MarkStyle } from "@/lib/storage";
import { raise } from "@/lib/top-layer";
import { findCovers } from "./covers";
import { type Box, clipPath, subtract } from "./region";
import type { Mark } from "./types";

/** A Mark and where it sits, in the Field's own coordinates (border-box corner, unscrolled). */
export interface PlacedMark {
  mark: Mark;
  boxes: FieldBox[];
}

/** Room below the Field's text box for an underline on its last line; a tint stays inside its line and gets none. */
const UNDERLINE_ROOM = 4;
/** The page's own UI can open over the Marks with no event Pebble hears (Docs' pill by a selection): looked for this often. */
const COVERS_MS = 150;

const WAVE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='6' height='4'%3E%3Cpath d='M0 3 Q1.5 0 3 3 T6 3' fill='none' stroke='black' stroke-width='1.3'/%3E%3C/svg%3E")`;

/**
 * One rule set per Mark Style (a setting); "line" is the default. Each draws
 * its bar in `--bar`, which darkens on the active Mark.
 */
const CSS = `
.pebble-marks { position: fixed; inset: 0 auto auto 0; width: 0; height: 0; margin: 0; padding: 0; border: 0; background: none; overflow: visible; pointer-events: none; z-index: 2147483646; }
.pebble-marks .clip { position: absolute; left: 0; top: 0; overflow: hidden; contain: strict; }
.pebble-marks .content { position: absolute; left: 0; top: 0; }
.pebble-marks .box { position: absolute; }
.pebble-marks .tint { position: absolute; inset: 0; border-radius: 3px; background: var(--tint); opacity: 0; transition: opacity 120ms ease-out; }
.pebble-marks .bar { position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 1px; background: var(--bar); transform-origin: 0 50%; }
.pebble-marks .enter .bar { animation: pebble-mark-in 220ms cubic-bezier(0.23, 1, 0.32, 1) backwards; }
.pebble-marks .spelling { --ink: rgb(229 72 77 / 0.85); --tint: rgb(229 72 77 / 0.14); }
.pebble-marks .grammar { --ink: rgb(214 140 18 / 0.9); --tint: rgb(214 140 18 / 0.16); }
.pebble-marks .spelling, .pebble-marks .grammar { --bar: var(--ink); }
.pebble-marks .active { --bar: color-mix(in srgb, var(--ink), black 18%); }
.pebble-marks .active .tint { opacity: 1; }
.pebble-marks[data-style="wavy"] .bar { bottom: -3px; height: 4px; border-radius: 0; -webkit-mask: ${WAVE} 0 0 / 6px 4px repeat-x; mask: ${WAVE} 0 0 / 6px 4px repeat-x; }
.pebble-marks[data-style="dots"] .bar { bottom: -2px; height: 3px; border-radius: 0; background: radial-gradient(circle at 1.5px 1.5px, var(--bar) 1.2px, transparent 1.5px) 0 0 / 5px 3px repeat-x; }
.pebble-marks[data-style="tint"] .tint { opacity: 0.8; }
.pebble-marks[data-style="tint"] .enter .tint { animation: pebble-fade-in 220ms ease-out backwards; }
.pebble-marks[data-style="tint"] .active .tint { opacity: 1; }
.pebble-marks[data-style="tint"] .bar { bottom: 0; opacity: 0.6; border-radius: 0 0 3px 3px; }
.pebble-marks[data-style="tint"] .active .bar { opacity: 1; }
@keyframes pebble-mark-in { from { transform: scaleX(0); opacity: 0; } }
@keyframes pebble-fade-in { from { opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .pebble-marks .bar, .pebble-marks .tint { animation: none !important; } .pebble-marks .tint { transition: none; } }
`;

/**
 * The underlines, drawn over the page in Pebble's shadow root and never in
 * the Field: the text, its undo and what gets sent stay exactly as written.
 * The layer ignores the pointer (hover is found by position), so every
 * click, selection and drag still reaches the page.
 *
 * Mark boxes are measured once per text or size change; scrolling, or the
 * Field moving any other way (see watchMoves), only moves two transforms.
 * The layer is clipped to the Field and to every scrolling box around it,
 * so a scrolled-away line's Mark doesn't draw over the page, and around the
 * page's own UI over the text (see covers.ts), which it would otherwise
 * paint over from the top layer. Those are looked for while Marks show;
 * scrolling only reads where the ones found are now.
 */
export class MarksLayer {
  private readonly root: HTMLDivElement;
  private readonly clip: HTMLDivElement;
  private readonly content: HTMLDivElement;
  private readonly shown = new Map<Mark, HTMLDivElement>();
  private field: HTMLElement | null = null;
  private clippers: Element[] = [];
  private active: Mark | null = null;
  private placed: PlacedMark[] = [];
  /** The clip's box in the viewport, as last placed. */
  private room: Box | null = null;
  private covers: Element[] = [];
  private coversTimer: number | undefined;
  private stopMoves = () => {};
  private placeFrame = 0;
  /** How far the Marks are drawn from where they were measured (`nudge`). */
  private shift = { x: 0, y: 0 };

  constructor(shadow: ShadowRoot) {
    const style = document.createElement("style");
    style.textContent = CSS;
    this.root = document.createElement("div");
    this.root.className = "pebble-marks";
    this.root.setAttribute("aria-hidden", "true");
    // In the top layer, so the Marks stay put when the host moves beside a Field in a transformed box (see placeHost).
    this.root.popover = "manual";
    this.clip = document.createElement("div");
    this.clip.className = "clip";
    this.content = document.createElement("div");
    this.content.className = "content";
    this.clip.append(this.content);
    this.root.append(style, this.clip);
    // First, so the Island (later in the shadow root) paints above the Marks.
    shadow.prepend(this.root);
    raise(this.root);
  }

  /**
   * Show `placed` over `field`, keeping the elements of Marks already shown (no new entrance).
   * With `enter` false, Marks new to the layer show at once too (on desktop: scrolled into sight).
   */
  show(field: HTMLElement, placed: PlacedMark[], enter = true): void {
    if (field !== this.field) {
      this.clear();
      this.field = field;
      this.clippers = clippingAncestors(field);
      const again = () => {
        this.placeFrame ||= requestAnimationFrame(() => {
          this.placeFrame = 0;
          this.place();
        });
      };
      // Nothing else says when the Field moves with no scroll (an attachment put above it).
      const stopWatch = watchMoves(field, again);
      // A box scrolling inside a shadow root (the Field, or a component's own panel) tells
      // the window nothing: scroll events stay in their root. Those are listened to here.
      const inShadow = [field, ...this.clippers].filter((el) => el.getRootNode() instanceof ShadowRoot);
      for (const el of inShadow) el.addEventListener("scroll", again, { passive: true });
      this.stopMoves = () => {
        stopWatch();
        for (const el of inShadow) el.removeEventListener("scroll", again);
      };
    }
    const keep = new Set(placed.map((p) => p.mark));
    for (const [mark, el] of this.shown) {
      if (keep.has(mark)) continue;
      el.remove();
      this.shown.delete(mark);
    }
    for (const { mark, boxes } of placed) {
      let el = this.shown.get(mark);
      if (!el) {
        el = document.createElement("div");
        // The entrance plays once: re-inserting the layer (the host moving
        // beside the Field and back) or showing it again would replay it.
        // A hidden page plays none: WebKit holds an animation begun there at
        // its first frame (the desktop overlay, the moment before it shows).
        el.className = document.hidden || !enter ? mark.kind : `${mark.kind} enter`;
        const entered = () => el!.classList.remove("enter");
        el.addEventListener("animationend", entered, { once: true });
        el.addEventListener("animationcancel", entered, { once: true });
        this.content.append(el);
        this.shown.set(mark, el);
      }
      el.classList.toggle("active", mark === this.active);
      drawBoxes(el, boxes);
    }
    this.placed = placed;
    // Closed if the page took the host out with its dialog; placeHost brought it back.
    raise(this.root);
    this.place();
    this.findCovers();
    if (!this.shown.size) this.stopCovers();
    else this.coversTimer ??= window.setInterval(() => this.findCovers(), COVERS_MS);
  }

  /** Whether the viewport point (x, y) is under the page's own UI, where no Mark shows. */
  covered(x: number, y: number): boolean {
    return this.covers.some((c) => {
      const r = c.getBoundingClientRect();
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    });
  }

  /** Follow the Field after the page or the Field scrolled or moved: transforms only. */
  place(): void {
    const field = this.field;
    if (!field || !field.isConnected) return this.clear();
    const r = field.getBoundingClientRect();
    // The Field's text box, then cut down by each scrolling box around it and the viewport.
    let left = r.left + field.clientLeft;
    let top = r.top + field.clientTop;
    let right = left + field.clientWidth;
    let bottom = top + field.clientHeight + (this.root.dataset.style === "tint" ? 0 : UNDERLINE_ROOM);
    for (const c of this.clippers) {
      const b = c.getBoundingClientRect();
      left = Math.max(left, b.left + c.clientLeft);
      top = Math.max(top, b.top + c.clientTop);
      right = Math.min(right, b.left + c.clientLeft + c.clientWidth);
      bottom = Math.min(bottom, b.top + c.clientTop + c.clientHeight);
    }
    right = Math.min(right, window.innerWidth);
    bottom = Math.min(bottom, window.innerHeight);
    const visible = right > left && bottom > top;
    this.clip.style.display = visible ? "" : "none";
    if (!visible) return;
    this.clip.style.transform = `translate(${left}px, ${top}px)`;
    this.clip.style.width = `${right - left}px`;
    this.clip.style.height = `${bottom - top}px`;
    const { x, y } = this.shift;
    this.content.style.transform = `translate(${r.left - left - field.scrollLeft + x}px, ${r.top - top - field.scrollTop + y}px)`;
    this.room = { left, top, width: right - left, height: bottom - top };
    this.cut(this.room);
  }

  /** Leave out of `room` (the clip's box, in the viewport) where the page's own UI is now. */
  private cut(room: Box): void {
    this.covers = this.covers.filter((c) => c.isConnected);
    const cuts = this.covers.map((c) => c.getBoundingClientRect()).filter((r) => r.width && r.height);
    const region = cuts.length ? subtract(room, cuts) : [room];
    // Untouched, `subtract` hands back `room` itself.
    if (region.length === 1 && region[0] === room) return void (this.clip.style.clipPath = "");
    // The clip's own coordinates.
    this.clip.style.clipPath = clipPath(region.map((b) => ({ ...b, left: b.left - room.left, top: b.top - room.top })));
  }

  /** Look for the page's own UI over the Marks shown, and cut it out. */
  private findCovers(): void {
    const { field, room } = this;
    if (!field || !room || document.hidden || this.clip.style.display === "none") return;
    const r = field.getBoundingClientRect();
    const ox = r.left - field.scrollLeft;
    const oy = r.top - field.scrollTop;
    const boxes = this.placed.flatMap((p) => p.boxes.map((b) => ({ ...b, left: ox + b.left, top: oy + b.top })));
    const own = (this.root.getRootNode() as ShadowRoot).host;
    // Cut again even when the same ones are found: one may have moved.
    this.covers = findCovers(field, boxes, room, own);
    this.cut(room);
  }

  private stopCovers(): void {
    window.clearInterval(this.coversTimer);
    this.coversTimer = undefined;
    this.covers = [];
    this.clip.style.clipPath = "";
  }

  /** How the Marks are drawn: a solid line, a wavy line, dots, or a tinted word. */
  setStyle(style: MarkStyle): void {
    if (this.root.dataset.style === style) return;
    this.root.dataset.style = style;
    if (this.field) this.place();
  }

  /**
   * Draw the Marks `x`, `y` pixels from where they were measured: on desktop, the text scrolled
   * in another app, and a few Marks re-measured said by how much (0, 0 when measured again).
   */
  nudge(x: number, y: number): void {
    if (x === this.shift.x && y === this.shift.y) return;
    this.shift = { x, y };
    if (this.field) this.place();
  }

  /** Keep the Marks but hide them, while what they're on moves (on desktop: a scroll or a drag). */
  setHidden(hidden: boolean): void {
    this.root.style.visibility = hidden ? "hidden" : "";
  }

  /**
   * Draw only inside `region` (viewport rectangles that don't overlap), or
   * everywhere (null). On desktop: the part of the box no other window covers.
   */
  setRegion(region: Box[] | null): void {
    this.root.style.clipPath = region ? clipPath(region) : "";
  }

  /** Light up one Mark (hovered, or the one the Island is open for). */
  setActive(mark: Mark | null): void {
    if (mark === this.active) return;
    this.shown.get(this.active!)?.classList.remove("active");
    this.active = mark;
    this.shown.get(mark!)?.classList.add("active");
  }

  clear(): void {
    for (const el of this.shown.values()) el.remove();
    this.shown.clear();
    this.shift = { x: 0, y: 0 };
    this.stopMoves();
    this.stopMoves = () => {};
    cancelAnimationFrame(this.placeFrame);
    this.placeFrame = 0;
    this.field = null;
    this.clippers = [];
    this.active = null;
    this.placed = [];
    this.room = null;
    this.stopCovers();
  }

  destroy(): void {
    this.clear();
    this.root.remove();
  }
}

/** One child per line the Mark covers, each a tint behind the word and a bar under it. */
function drawBoxes(el: HTMLDivElement, boxes: FieldBox[]) {
  while (el.childElementCount > boxes.length) el.lastElementChild!.remove();
  boxes.forEach((b, i) => {
    let box = el.children[i] as HTMLDivElement | undefined;
    if (!box) {
      box = document.createElement("div");
      box.className = "box";
      const tint = document.createElement("div");
      tint.className = "tint";
      const bar = document.createElement("div");
      bar.className = "bar";
      box.append(tint, bar);
      el.append(box);
    }
    const s = box.style;
    s.left = `${b.left}px`;
    s.top = `${b.top}px`;
    s.width = `${b.width}px`;
    s.height = `${b.height}px`;
  });
}

/**
 * Ancestors that clip their content (scroll boxes and overflow: hidden),
 * nearest first. Walked as the page is laid out, not as its nodes are held:
 * from a slotted element into its slot, and out of a shadow root to its host,
 * so a scrolling panel on the far side of a component's boundary counts.
 */
function clippingAncestors(el: HTMLElement): Element[] {
  const out: Element[] = [];
  for (let n = layoutParent(el); n && n !== document.documentElement; n = layoutParent(n)) {
    if (n === document.body) break;
    const s = getComputedStyle(n);
    if (s.overflowX !== "visible" || s.overflowY !== "visible") out.push(n);
  }
  return out;
}

/** The element `el` is laid out in: its slot if it's slotted, its parent, or its shadow root's host. */
function layoutParent(el: Element): Element | null {
  if (el.assignedSlot) return el.assignedSlot;
  if (el.parentElement) return el.parentElement;
  const root = el.parentNode;
  return root instanceof ShadowRoot ? root.host : null;
}
