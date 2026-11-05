/**
 * Caret geometry for `<input>` and `<textarea>`, which expose no caret
 * rectangle. A hidden "mirror" div copies the field's text styles, holds the
 * text up to the caret, and a marker span shows where the caret would be.
 */
const MIRRORED = [
  "direction", "boxSizing", "width", "height", "overflowX", "overflowY",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "borderStyle",
  "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "fontStyle", "fontVariant", "fontWeight", "fontStretch", "fontSize", "fontSizeAdjust",
  "lineHeight", "fontFamily", "fontFeatureSettings", "fontKerning",
  "textAlign", "textTransform", "textIndent", "textDecoration",
  "letterSpacing", "wordSpacing", "tabSize", "whiteSpace", "wordWrap", "wordBreak", "overflowWrap",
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

/** Viewport rectangle of the caret at `position` in a text control. */
export function textControlCaretRect(
  el: HTMLInputElement | HTMLTextAreaElement,
  position: number,
): CaretRect {
  const div = getMirror();
  const computed = getComputedStyle(el);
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
    style.lineHeight = computed.height !== "auto" && computed.lineHeight === "normal" ? computed.height : computed.lineHeight;
  } else {
    style.whiteSpace = "pre-wrap";
    style.overflowWrap = "break-word";
  }

  const text = el.value.slice(0, position);
  div.textContent = isInput ? text.replace(/\s/g, " ") : text;
  const marker = document.createElement("span");
  // Some text after the caret so line wrapping matches the real field.
  marker.textContent = el.value.slice(position) || ".";
  div.appendChild(marker);

  const lineHeight = parseFloat(computed.lineHeight) || parseFloat(computed.fontSize) * 1.25;
  const box = el.getBoundingClientRect();
  const border = {
    top: parseFloat(computed.borderTopWidth) || 0,
    left: parseFloat(computed.borderLeftWidth) || 0,
  };
  // offsetLeft/Top are measured from the mirror's padding edge, i.e. inside its border.
  const rect = {
    left: box.left + border.left + marker.offsetLeft - el.scrollLeft,
    top: box.top + border.top + marker.offsetTop - el.scrollTop,
    height: Math.min(lineHeight, box.height),
  };
  div.textContent = "";
  return rect;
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
