import { isLinux } from "@/lib/keys";
import { type Area, islandRegion } from "~/native";

/** How often the Island's place is looked at while it shows: it follows the caret and animates. */
const EVERY_MS = 50;

/** What can be clicked: the Island, and what its open layers hold (the Style menu, a tip). */
const CLICKABLE = ".island, .pebble-layer:popover-open > *";

/**
 * Tells Rust where the Island and its menus are, so the window takes the
 * pointer there and nowhere else (`linux::pointer`): a Candidate, a Rewrite and
 * the Style menu can be clicked, as on a web page, while a click anywhere else
 * on the monitor the window covers reaches the app under it.
 *
 * Differs from the extension on Windows and macOS: their Island takes clicks
 * only in the Composer, as their windows let the pointer through all or nothing.
 */
export function watchRegion(): () => void {
  if (!isLinux) return () => {};
  let last = "[]";
  let timer: number | undefined;
  const look = () => {
    const shown = [...document.querySelectorAll<HTMLElement>(CLICKABLE)];
    const areas: Area[] = shown
      .map((el) => el.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0)
      .map(({ left, top, width, height }) => ({ left, top, width, height }));
    const now = JSON.stringify(areas);
    if (now !== last) {
      last = now;
      void islandRegion(areas).catch(() => {});
    }
    // Only while something shows: an Island hidden all day costs nothing.
    if (shown.length > 0 && timer === undefined) timer = window.setInterval(look, EVERY_MS);
    if (shown.length === 0 && timer !== undefined) {
      window.clearInterval(timer);
      timer = undefined;
    }
  };
  // The Island and the menus come and go as React renders them.
  const observer = new MutationObserver(look);
  observer.observe(document.body, { childList: true, subtree: true });
  look();
  return () => {
    observer.disconnect();
    window.clearInterval(timer);
    void islandRegion([]).catch(() => {});
  };
}
