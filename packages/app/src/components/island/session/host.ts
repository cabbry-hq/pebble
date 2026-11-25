import { raise, reraise } from "@/lib/top-layer";
import { hide, islandState, type IslandSession } from "./session";

/** Long enough for the Island's exit to finish before its host moves back. */
const RETURN_AFTER_MS = 800;

/** Where each host was mounted (the page's root on a site), to go back to once the Island closes. */
const mountedAt = new WeakMap<HTMLElement, ParentNode>();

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
  if (islandState(s).kind !== "hidden" && s.field) {
    moveTo(host, besideField(s.field.el));
    return;
  }
  if (!host.isConnected) return moveTo(host, root);
  const home = root;
  if (host.parentNode !== home)
    returnTimers.set(
      host,
      window.setTimeout(() => islandState(s).kind === "hidden" && moveTo(host, home), RETURN_AFTER_MS),
    );
}

function moveTo(host: HTMLElement, parent: ParentNode): void {
  // Already there: stay, even if the page added children after it (moving a focused Composer blurs it).
  if (host.parentNode === parent) return;
  // Taking a node out of the page closes its popovers: open them again after, in the same order.
  const open = [...(host.shadowRoot?.querySelectorAll<HTMLElement>(":popover-open") ?? [])];
  parent.append(host);
  for (const el of open) raise(el);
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
