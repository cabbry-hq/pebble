import { drawn, placeHost, refusedBy, rescueHost } from "./host";
import { hide, islandState, type IslandSession } from "./session";

/** How often a page may take the host out while one Island shows before Pebble stops trying. */
const MAX_EVICTIONS = 3;

/**
 * Pebble takes keys only for an Island the writer can see.
 *
 * The page decides whether what Pebble adds gets drawn: a web component's
 * slots (Reddit's composer), a framework that removes children it didn't
 * render, whatever comes next. An Island the page doesn't draw would still
 * take Alt, Tab, Enter and the digits, and the writer would see keys do
 * nothing. So a moment after the Island opens it is checked; one the page
 * doesn't show goes to the page's root, and if it still can't be seen there
 * the Island closes and leaves this Field's keys to the page, as if Pebble
 * weren't there.
 *
 * Returns a stop.
 */
export function watchSeen(s: IslandSession): () => void {
  const host = s.shadowHost;
  let frame = 0;
  let evictions = 0;
  const later = (fn: () => void) => {
    cancelAnimationFrame(frame);
    // Two frames: React commits, the shell opens its popover and measures, Floating UI places it.
    frame = requestAnimationFrame(() => (frame = requestAnimationFrame(fn)));
  };
  const check = () => {
    if (islandState(s).kind === "hidden" || islandSeen(s)) return;
    rescueHost(s);
    watchParent();
    later(() => {
      if (islandState(s).kind !== "hidden" && !islandSeen(s)) giveUp(s);
    });
  };

  // A page that takes the host out while the Island shows (a framework
  // re-rendering the Field's parent, a component throwing out what it didn't
  // slot): that parent is skipped from now on and the host placed again, at
  // once. A page that keeps taking it out wherever it goes gets its keys back.
  let watched: ParentNode | null = null;
  const removals = new MutationObserver(() => {
    if (islandState(s).kind === "hidden" || host.isConnected || !watched) return watchParent();
    refusedBy(watched);
    if (++evictions > MAX_EVICTIONS) return giveUp(s);
    placeHost(s);
    watchParent();
    // Taken out, the Composer lost focus with it: give it back, so typing lands there.
    if (islandState(s).kind === "composer") focusComposer(s);
  });
  const watchParent = () => {
    removals.disconnect();
    watched = islandState(s).kind === "hidden" ? null : host.parentNode;
    if (watched) removals.observe(watched, { childList: true });
  };

  const unsubscribe = s.store.subscribe((now, before) => {
    if (now.state === before.state) return;
    if (now.state.kind === "hidden") evictions = 0;
    // placeHost ran first (followField subscribed earlier): watch where the host is now.
    watchParent();
    if (now.state.kind !== before.state.kind && now.state.kind !== "hidden") later(check);
  });
  return () => {
    cancelAnimationFrame(frame);
    removals.disconnect();
    unsubscribe();
  };
}

/**
 * Before the Island takes a key: still on the page with its popover open?
 * Cheap enough for every press (no layout). A page that took the host out
 * since gets it back at the root; if the Island still isn't open, it closes
 * and the key goes to the page. False when the key isn't the Island's.
 */
export function stillSeen(s: IslandSession): boolean {
  if (islandState(s).kind === "hidden") return true;
  if (islandOpen(s)) return true;
  rescueHost(s);
  if (islandOpen(s)) return true;
  giveUp(s);
  return false;
}

/** Whether Pebble may take keys for the Island in `el`: not where it couldn't be shown. */
export function mayShowIn(s: IslandSession, el: HTMLElement): boolean {
  return s.unseenIn !== el;
}

function focusComposer(s: IslandSession): void {
  const input = s.shadowHost.shadowRoot?.querySelector<HTMLTextAreaElement>('textarea[aria-label="Instruction"]');
  input?.focus({ preventScroll: true });
  input?.setSelectionRange(input.value.length, input.value.length);
}

function giveUp(s: IslandSession): void {
  s.unseenIn = s.field?.el ?? null;
  hide(s);
}

/** The Island's popovers: two while one shell leaves and the next arrives. */
const islands = (s: IslandSession) => [...(s.shadowHost.shadowRoot?.querySelectorAll<HTMLElement>(".island") ?? [])];

function open(el: HTMLElement): boolean {
  try {
    return el.matches(":popover-open");
  } catch {
    return true; // No Popover API: shown with fixed position and z-index.
  }
}

function islandOpen(s: IslandSession): boolean {
  return s.shadowHost.isConnected && islands(s).some(open);
}

/**
 * The full check: the page draws the host, and an open Island has a box. One
 * off screen counts as unseen only when Pebble had nowhere to point it (the
 * caret couldn't be measured); a caret scrolled out of view hides it on purpose.
 */
export function islandSeen(s: IslandSession): boolean {
  if (!islandOpen(s) || !drawn(s.shadowHost)) return false;
  return islands(s).some((el) => {
    if (!open(el)) return false;
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const offScreen = r.bottom <= 0 || r.top >= innerHeight || r.right <= 0 || r.left >= innerWidth;
    return !offScreen || s.anchor() !== null;
  });
}
