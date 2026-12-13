import { raise, reraise } from "@/lib/top-layer";
import { hide, islandState, type IslandSession } from "./session";

/** Long enough for the Island's exit to finish before its host moves back. */
const RETURN_AFTER_MS = 800;

/** Where each host was mounted (the page's root on a site), to go back to once the Island closes. */
const mountedAt = new WeakMap<HTMLElement, ParentNode>();

/** Parents that took the host out after it was put in them (see seen.ts): placements skip them. */
const refused = new WeakSet<ParentNode>();

/** `parent` took the host out: don't put it there again. */
export function refusedBy(parent: ParentNode): void {
  refused.add(parent);
}

/**
 * While the Island shows, its shadow host sits beside the Field (last child of
 * the Field's parent); once it closes, the host goes back to the page's root.
 *
 * Beside the Field, Pebble is inside whatever box the page keeps focus and
 * presses in, whoever built it and however it's marked: a focus trap sees the
 * Composer as its own (left outside, the trap pulls focus back and the
 * Composer closes, as on X), a dialog that closes on a press outside it stays
 * open when a Candidate is clicked, and a modal <dialog> doesn't make the
 * Island inert. Everything Pebble draws is in the top layer, so it looks the
 * same wherever the host is; the host itself takes no space.
 *
 * Only while the Island shows, so a page rule counting from the end
 * (`> :last-child`, `:only-child`) can only see the host meanwhile.
 *
 * Returns a stop.
 */
export function followField(s: IslandSession): () => void {
  const unsubscribe = s.store.subscribe((now, before) => {
    if (now.state !== before.state) placeHost(s);
  });
  placeHost(s);
  // Going full screen puts the page's element above what Pebble already shows: show it again
  // on top, or hide the Island if the full-screen element doesn't hold its Field.
  const onFullscreen = () => {
    const full = document.fullscreenElement;
    if (full && s.field && !full.contains(s.field.el) && islandState(s).kind !== "hidden") hide(s);
    for (const el of s.shadowHost.shadowRoot?.querySelectorAll<HTMLElement>(":popover-open") ?? []) reraise(el);
  };
  document.addEventListener("fullscreenchange", onFullscreen);
  return () => {
    document.removeEventListener("fullscreenchange", onFullscreen);
    unsubscribe();
    window.clearTimeout(returnTimers.get(s.shadowHost));
  };
}

const returnTimers = new WeakMap<HTMLElement, number>();

/**
 * Put the host where it belongs now: beside the Field while the Island shows,
 * at the root a moment after it closes (or straight away when the page took
 * it out). Also called when the Field changes, to bring back a host the page
 * removed along with its dialog.
 */
export function placeHost(s: IslandSession): void {
  const host = s.shadowHost;
  let root = mountedAt.get(host);
  if (!root) {
    root = host.parentNode ?? document.documentElement;
    mountedAt.set(host, root);
  }
  window.clearTimeout(returnTimers.get(host));
  if (islandState(s).kind !== "hidden" && s.field) return placeBeside(host, s.field.el, root);
  if (!host.isConnected) return moveTo(host, root);
  const home = root;
  if (host.parentNode !== home)
    returnTimers.set(
      host,
      window.setTimeout(() => islandState(s).kind === "hidden" && moveTo(host, home), RETURN_AFTER_MS),
    );
}

/**
 * Beside the Field, or as near it as the page draws the host. The page decides
 * whether a child it doesn't know about is drawn at all: a shadow host shows
 * only what its slots take (Reddit's composer has named slots alone), and a
 * stylesheet can hide children it doesn't expect. A host the page doesn't draw
 * hides the whole Island while Pebble goes on taking keys for it, so each spot
 * is checked, the next one out tried, and the page's root is the last resort.
 */
function placeBeside(host: HTMLElement, el: Element, root: ParentNode): void {
  const reopen = toReopen(host);
  try {
    for (let parent: ParentNode | null = besideField(el); parent; parent = outward(parent)) {
      if (refused.has(parent)) continue;
      put(host, parent, slotBeside(el, parent));
      if (drawn(host)) return;
    }
    put(host, root);
  } finally {
    for (const p of reopen) raise(p);
  }
}

/**
 * Back to the page's root, the one place the page always draws, with the
 * Island open again: for a host the page took out or hid after it was placed
 * (see seen.ts). The next placement may try beside the Field again.
 */
export function rescueHost(s: IslandSession): void {
  const host = s.shadowHost;
  moveTo(host, mountedAt.get(host) ?? document.documentElement);
}

/** Whether the page gives the host a box (WebKit before 17.4 can't say: assume it does). */
export function drawn(host: HTMLElement): boolean {
  return host.checkVisibility?.() ?? true;
}

/** The next spot out: the parent's own parent, through a shadow root to its host's, stopping at the document. */
function outward(node: ParentNode): ParentNode | null {
  const next = node instanceof ShadowRoot ? node.host.parentNode : node.parentNode;
  return !next || next instanceof Document ? null : next;
}

function moveTo(host: HTMLElement, parent: ParentNode, slot = ""): void {
  const reopen = toReopen(host);
  put(host, parent, slot);
  for (const p of reopen) raise(p);
}

/** Into `parent` (in `slot`), opening nothing: the caller opens the popovers again once it's settled. */
function put(host: HTMLElement, parent: ParentNode, slot = ""): void {
  if (host.slot !== slot) host.slot = slot;
  // Already there: stay, even if the page added children after it (moving a focused Composer blurs it).
  if (host.parentNode === parent) return;
  parent.append(host);
}

/**
 * The popovers to open again after a move: taking a node out of the page closes
 * its popovers. Those open now, in the same order; for a host the page already
 * took out, the Island itself (it opens its popover only when it mounts).
 */
function toReopen(host: HTMLElement): HTMLElement[] {
  const sr = host.shadowRoot;
  if (!sr) return [];
  return [...sr.querySelectorAll<HTMLElement>(host.isConnected ? ":popover-open" : ".island")];
}

/**
 * The Field's parent, past what a press inside would act on (a label focuses
 * its control, a link follows) and outside any editable text: an editor
 * owns everything under its root.
 */
export function besideField(el: Element): ParentNode {
  let top = el;
  while (top.parentElement?.isContentEditable) top = top.parentElement;
  let p: ParentNode | null = top.parentNode;
  while (p instanceof HTMLElement && (p.isContentEditable || p.matches("label, button, a, summary"))) p = p.parentNode;
  // In a designMode document (TinyMCE's frame) even <html> is editable: the root element it is.
  if (!p || p instanceof Document) return el.ownerDocument.documentElement;
  return p;
}

/**
 * The slot the host takes in `parent`: the one the branch holding the Field
 * fills. Sharing it keeps the host inside the box the page treats as the
 * Field's (Reddit's composer, whose shadow root has named slots only) instead
 * of a level out. Read from the branch, not the shadow root, so a closed root
 * works too; without a shadow root the attribute does nothing.
 */
export function slotBeside(el: Element, parent: ParentNode): string {
  if (!(parent instanceof Element)) return "";
  // Up through shadow roots too: past one, the branch is that root's host.
  let child: Node | null = el;
  while (child && child.parentNode !== parent)
    child = child.parentNode ?? (child instanceof ShadowRoot ? child.host : null);
  return child instanceof Element ? child.slot : "";
}
