import { useLayoutEffect, type RefObject } from "react";

/**
 * Chrome ignores `@property` rules inside a shadow root, so animated custom
 * properties registered there never interpolate. Components that emit their
 * own <style> (border-beam does, with per-instance property names) get their
 * `@property` rules copied to one <style> in the page's <head>, where they
 * register for the whole document, shadow roots included.
 */
let pageSheet: HTMLStyleElement | null = null;
const hoisted = new Set<string>();

function hoist(root: ParentNode) {
  for (const style of root.querySelectorAll("style")) {
    for (const rule of style.textContent?.match(/@property\s+--[\w-]+\s*\{[^}]*\}/g) ?? []) {
      if (hoisted.has(rule)) continue;
      hoisted.add(rule);
      if (!pageSheet?.isConnected) {
        pageSheet = document.createElement("style");
        pageSheet.setAttribute("data-dyslexia-properties", "");
        (document.head ?? document.documentElement).append(pageSheet);
      }
      pageSheet.append(document.createTextNode(`${rule}\n`));
    }
  }
}

/** Hoists the `@property` rules rendered under `ref` whenever `deps` change. */
export function useHoistAtProperty(ref: RefObject<HTMLElement | null>, deps: unknown[]) {
  useLayoutEffect(() => {
    if (ref.current) hoist(ref.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- caller-provided deps
  }, deps);
}
