/**
 * Caret geometry for `<input>` and `<textarea>`, which expose no caret
 * rectangle. A hidden "mirror" div copies the field's text styles, holds the
 * text up to the caret, and a marker span shows where the caret would be.
 */
const MIRRORED = [
  "direction",
  "boxSizing",
  "width",
  "height",
  "overflowX",
  "overflowY",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "borderStyle",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "fontStyle",
  "fontVariant",
  "fontWeight",
  "fontStretch",
  "fontSize",
  "fontSizeAdjust",
  "lineHeight",
  "fontFamily",
  "fontFeatureSettings",
  "fontKerning",
  "textAlign",
  "textTransform",
  "textIndent",
  "textDecoration",
  "letterSpacing",
  "wordSpacing",
  "tabSize",
  "whiteSpace",
  "wordWrap",
  "wordBreak",
  "overflowWrap",
] as const;

let mirror: HTMLDivElement | null = null;
let mirrorHost: Node | null = null;

/** The mirror lives in our shadow root, out of sight of the page's MutationObservers. */
export function setMirrorHost(host: Node) {
  mirrorHost = host;
}

function getMirror(): HTMLDivElement {
  if (mirror && mirror.isConnected) return mirror;
  mirror = document.createElement("div");
  mirror.setAttribute("aria-hidden", "true");
  (mirrorHost ?? document.body).appendChild(mirror);
  return mirror;
}

export interface CaretRect {
  left: number;
  top: number;
  height: number;
}

/**
 * The mirror's answer for one field, text, caret position and width. The
 * Island asks for the caret several times per keystroke (render, positioning,
 * resize observers, scroll frames); only the first ask pays for the mirror.
 */
interface MirrorResult {
  el: HTMLInputElement | HTMLTextAreaElement;
  position: number;
  value: string;
  width: number;
  font: string;
  left: number;
  top: number;
  lineHeight: number;
}
let last: MirrorResult | null = null;

/** Viewport rectangle of the caret at `position` in a text control. */
export function textControlCaretRect(el: HTMLInputElement | HTMLTextAreaElement, position: number): CaretRect {
  const computed = getComputedStyle(el);
  const box = el.getBoundingClientRect();
  const width = el.clientWidth;
  const font = computed.font;
  const hit =
    last &&
    last.el === el &&
    last.position === position &&
    last.width === width &&
    last.font === font &&
    last.value === el.value
      ? last
      : (last = measureMirror(el, position, computed, width, font));
  // Scroll and the field's box are cheap to read, and change without the text changing.
  return {
    left: box.left + hit.left - el.scrollLeft,
    top: box.top + hit.top - el.scrollTop,
    height: Math.min(hit.lineHeight, box.height),
  };
}

/** A box in a field's own coordinates: from its border-box corner, unscrolled. */
export interface FieldBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Where each span of a text control's value sits (one box per line it covers),
 * in the field's own coordinates. One layout of the mirror for every span.
 */
export function textControlSpanBoxes(
  el: HTMLInputElement | HTMLTextAreaElement,
  spans: readonly { start: number; end: number }[],
): FieldBox[][] {
  const computed = getComputedStyle(el);
  const div = getMirror();
  styleMirror(div, el, computed);
  const value = el.nodeName === "INPUT" ? el.value.replace(/\s/g, " ") : el.value;
  const marks: HTMLSpanElement[] = [];
  let at = 0;
  for (const span of spans) {
    if (span.start < at) {
      marks.push(document.createElement("span"));
      continue;
    }
    div.append(value.slice(at, span.start));
    const s = document.createElement("span");
    s.textContent = value.slice(span.start, span.end);
    div.append(s);
    marks.push(s);
    at = span.end;
  }
  div.append(value.slice(at) || ".");
  const origin = div.getBoundingClientRect();
  const boxes = marks.map((s) =>
    [...s.getClientRects()].map((r) => ({
      left: r.left - origin.left,
      top: r.top - origin.top,
      width: r.width,
      height: r.height,
    })),
  );
  div.textContent = "";
  return boxes;
}

/** Copy a text control's text styles onto the hidden mirror. */
function styleMirror(div: HTMLDivElement, el: HTMLInputElement | HTMLTextAreaElement, computed: CSSStyleDeclaration) {
  const isInput = el.nodeName === "INPUT";
  const style = div.style;
  style.position = "fixed";
  style.top = "0";
  style.left = "-99999px";
  style.visibility = "hidden";
  style.pointerEvents = "none";
  style.contain = "layout paint";
  for (const prop of MIRRORED) style[prop] = computed[prop];
  style.overflow = "hidden";
  if (isInput) {
    style.whiteSpace = "pre";
    style.height = computed.height;
    style.lineHeight =
      computed.height !== "auto" && computed.lineHeight === "normal" ? computed.height : computed.lineHeight;
  } else {
    style.whiteSpace = "pre-wrap";
    style.overflowWrap = "break-word";
  }
}

/** Marker offset inside the field (border included), from a styled copy of its text. */
function measureMirror(
  el: HTMLInputElement | HTMLTextAreaElement,
  position: number,
  computed: CSSStyleDeclaration,
  width: number,
  font: string,
): MirrorResult {
  const div = getMirror();
  const isInput = el.nodeName === "INPUT";
  styleMirror(div, el, computed);

  const text = el.value.slice(0, position);
  div.textContent = isInput ? text.replace(/\s/g, " ") : text;
  const marker = document.createElement("span");
  // Some text after the caret so line wrapping matches the real field.
  marker.textContent = el.value.slice(position) || ".";
  div.appendChild(marker);

  const lineHeight = parseFloat(computed.lineHeight) || parseFloat(computed.fontSize) * 1.25;
  // offsetLeft/Top are measured from the mirror's padding edge, i.e. inside its border.
  const result: MirrorResult = {
    el,
    position,
    value: el.value,
    width,
    font,
    left: (parseFloat(computed.borderLeftWidth) || 0) + marker.offsetLeft,
    top: (parseFloat(computed.borderTopWidth) || 0) + marker.offsetTop,
    lineHeight,
  };
  div.textContent = "";
  return result;
}

/**
 * Viewport rectangle of a word's own glyphs in rich text, on the line it sits
 * on. A collapsed range at the word's start can't say that: right after a soft
 * wrap (in `white-space: pre-wrap`, as ProseMirror lays out) it reports the end
 * of the line before first, where the wrapping space hangs.
 */
export function rangeWordRect(node: Text, start: number, end: number): CaretRect | null {
  const range = document.createRange();
  try {
    range.setStart(node, start);
    range.setEnd(node, end);
  } catch {
    return null;
  }
  for (const r of range.getClientRects()) if (r.width) return { left: r.left, top: r.top, height: r.height };
  return rangeCaretRect(node, start);
}

/** Viewport rectangle of a DOM position in rich text. */
export function rangeCaretRect(node: Node, offset: number): CaretRect | null {
  const range = document.createRange();
  try {
    range.setStart(node, offset);
    range.collapse(true);
  } catch {
    return null;
  }
  let rect = range.getClientRects()[0];
  if (!rect && node.nodeType === Node.TEXT_NODE && offset > 0) {
    // A collapsed range at a line edge often has no rects; measure the character before it.
    range.setStart(node, offset - 1);
    range.setEnd(node, offset);
    const r = range.getClientRects();
    const last = r[r.length - 1];
    if (last) return { left: last.right, top: last.top, height: last.height };
  }
  if (!rect && node.nodeType === Node.TEXT_NODE && offset < (node.textContent?.length ?? 0)) {
    range.setStart(node, offset);
    range.setEnd(node, offset + 1);
    rect = range.getClientRects()[0];
  }
  if (!rect) {
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
    const box = el?.getBoundingClientRect();
    return box ? { left: box.left, top: box.top, height: Math.min(box.height, 20) } : null;
  }
  return { left: rect.left, top: rect.top, height: rect.height };
}
