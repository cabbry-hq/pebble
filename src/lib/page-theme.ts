import type { ResolvedTheme } from "./theme";

/**
 * Whether the site looks light or dark right now, for the "Match site" theme.
 *
 * Sites mark dark mode in a hundred ways (`.dark`, `data-theme`, `[dark]`,
 * `data-color-mode`, or just a dark stylesheet), so instead of guessing at
 * markers we look at what the writer sees: the first solid background behind
 * the focused Field. A dark sidebar on a light page counts as dark there.
 */

const DARK_QUERY = "(prefers-color-scheme: dark)";
/**
 * Relative luminance where black and white text have equal contrast. Darker
 * backgrounds read as dark mode.
 */
const DARK_BELOW = 0.179;
/** Backgrounds more see-through than this let what's under them show. */
const SOLID_ALPHA = 0.5;
/** Theme switches often fade the background, so look again once it lands. */
const SETTLE_MS = 450;
/**
 * Attributes a wrapper flips to change theme. Ancestors of the Field are
 * watched for these only, so unrelated churn (aria-*, data-state) costs nothing.
 */
const THEME_ATTRIBUTES = [
  "class",
  "style",
  "data-theme",
  "data-mode",
  "data-color-mode",
  "data-color-scheme",
  "theme",
  "dark",
];

let ctx: OffscreenCanvasRenderingContext2D | null | undefined;
const parsed = new Map<string, [number, number, number, number]>();

/**
 * Any CSS color as sRGB 0–255 plus alpha 0–1. Computed styles keep modern
 * colors as written (`oklch(…)`, `color-mix(…)`), so let a canvas convert them.
 */
function rgba(color: string): [number, number, number, number] | null {
  const hit = parsed.get(color);
  if (hit) return hit;
  if (color === "transparent" || color === "rgba(0, 0, 0, 0)") return [0, 0, 0, 0];
  if (ctx === undefined) {
    try {
      ctx = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
    } catch {
      ctx = null;
    }
  }
  if (!ctx) return null;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
  const out: [number, number, number, number] = [r, g, b, a / 255];
  if (parsed.size > 200) parsed.clear();
  parsed.set(color, out);
  return out;
}

function luminance([r, g, b]: [number, number, number, number]) {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** Our own content-script host: focus in the Composer says nothing about the site. */
const OWN_HOST = "PEBBLE-ISLAND";

/** The element focus is really in, through open shadow roots; null while it's in the Island. */
function deepActive(): Element | null {
  let el: Element | null = document.activeElement;
  while (el?.shadowRoot?.activeElement) {
    if (el.tagName === OWN_HOST) return null;
    el = el.shadowRoot.activeElement;
  }
  return el;
}

/** Parent element, stepping out of shadow roots to their host. */
function up(el: Element): Element | null {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode();
  return root instanceof ShadowRoot ? root.host : null;
}

/** What the page shows when nothing paints a background: the canvas color. */
function canvasTheme(): ResolvedTheme {
  const scheme = getComputedStyle(document.documentElement).colorScheme;
  if (!/dark/.test(scheme)) return "light";
  // "light dark" lets the OS choose; "dark" alone is always dark.
  if (/light/.test(scheme)) return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
  return "dark";
}

/** The theme the site shows behind `from` (default: wherever focus is). */
export function detectPageTheme(from: Element | null = deepActive() ?? document.body): ResolvedTheme {
  let el: Element | null = from ?? document.documentElement;
  for (; el; el = up(el)) {
    const color = rgba(getComputedStyle(el).backgroundColor);
    if (!color) break;
    if (color[3] >= SOLID_ALPHA) return luminance(color) < DARK_BELOW ? "dark" : "light";
  }
  return canvasTheme();
}

/**
 * Calls `onChange` with the site's theme now and whenever it may have changed:
 * focus moving to another Field, the site toggling a class or attribute on
 * <html>, <body> or a wrapper around the Field (`#app.dark`), or the OS
 * switching. Returns a stop function.
 */
export function watchPageTheme(onChange: (theme: ResolvedTheme) => void): () => void {
  let last: ResolvedTheme | null = null;
  let frame = 0;
  let settle = 0;
  const check = () => {
    frame = 0;
    const active = deepActive();
    // Focus moved into the Composer: keep the theme of the Field it came from.
    if (!active && last) return;
    const next = detectPageTheme(active ?? document.body);
    if (active !== watched) watchChain(active);
    if (next !== last) onChange((last = next));
  };
  // The Field's own ancestors, which <html> and <body> observers can't see.
  let watched: Element | null = null;
  const chain = new MutationObserver(() => changed());
  const watchChain = (from: Element | null) => {
    watched = from;
    chain.disconnect();
    for (let el = from; el && el !== document.body && el !== document.documentElement; el = up(el)) {
      chain.observe(el, { attributes: true, attributeFilter: THEME_ATTRIBUTES });
    }
  };
  const soon = () => {
    if (!frame) frame = requestAnimationFrame(check);
  };
  const changed = () => {
    soon();
    clearTimeout(settle);
    settle = window.setTimeout(soon, SETTLE_MS);
  };

  check();
  document.addEventListener("focusin", soon, true);
  const media = window.matchMedia(DARK_QUERY);
  media.addEventListener("change", changed);
  const observer = new MutationObserver(changed);
  const observe = () => {
    const options = { attributeFilter: [...THEME_ATTRIBUTES] };
    observer.observe(document.documentElement, options);
    if (document.body) observer.observe(document.body, options);
  };
  observe();
  // <body> can be replaced wholesale by some single-page apps.
  const bodySwap = new MutationObserver(() => {
    observe();
    changed();
  });
  bodySwap.observe(document.documentElement, { childList: true });

  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(settle);
    document.removeEventListener("focusin", soon, true);
    media.removeEventListener("change", changed);
    observer.disconnect();
    chain.disconnect();
    bodySwap.disconnect();
  };
}
