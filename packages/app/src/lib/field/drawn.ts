import type { FieldBox } from "./caret";
import type { Field } from "./field";

/**
 * What changed in a drawn Field: the writer typed, the text changed some
 * other way or moved on screen, the caret moved, or focus went into or out
 * of it (the page may type through a frame, whose focus the page's own
 * `focusin` doesn't tell).
 */
export type DrawnChange = "typed" | "text" | "caret" | "focus";

/**
 * A Field whose text the page draws itself (Google Docs paints its document
 * on a canvas): no node holds the words or the caret, so the Field says what
 * its text is, where it sits, and when either changes. A site rule makes one
 * (see src/lib/sites); `el` is the box the text scrolls in.
 */
export interface DrawnField extends Field {
  /** The text Marks are found in. */
  text(): string;
  /** The caret's offset in `text()`. Null with a selection. */
  caret(): number | null;
  /** Where each span of `text()` sits, one box per line, in `el`'s own coordinates. None for text the page hasn't drawn. */
  boxes(spans: readonly { start: number; end: number }[]): FieldBox[][];
  /** The window the Field's keys are pressed in: the page may type through a frame of its own. */
  readonly keys: Window;
  /**
   * Whether `hit`, the page's topmost element at a point on the text, is the
   * page's drawing of the text, not its own UI floating over it (a toolbar in
   * `el`). Without it, everything in `el` counts as the drawing.
   */
  drawsAt?(hit: Element): boolean;
}

const fields = new WeakMap<HTMLElement, DrawnField>();
let focused: (() => DrawnField | null) | null = null;
const listeners = new Set<(field: DrawnField, change: DrawnChange) => void>();

/** A site rule's own Field: `find` returns it while the writer is in it. */
export function setSiteField(find: (() => DrawnField | null) | undefined): void {
  focused = find ?? null;
}

/** The site's own Field, if the writer is in it now. */
export function siteField(): DrawnField | null {
  const field = focused?.() ?? null;
  if (field) fields.set(field.el, field);
  return field;
}

/** The drawn Field whose box is `el`, focused or not. */
export function drawnField(el: HTMLElement): DrawnField | null {
  return fields.get(el) ?? null;
}

/** Hear every change in a drawn Field. Returns a stop. */
export function onDrawnChange(listener: (field: DrawnField, change: DrawnChange) => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** A drawn Field tells what changed in it. */
export function drawnChanged(field: DrawnField, change: DrawnChange): void {
  for (const listener of listeners) listener(field, change);
}
