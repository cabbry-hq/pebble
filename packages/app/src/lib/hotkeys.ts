import { defineAppHotkeys } from "@tanstack/react-hotkeys";

/**
 * Rebindable commands. They all fire while focus is in someone else's text
 * field, so they listen in the capture phase (before the page's own handlers)
 * and do not skip inputs. Each takes its key from the page itself, only when
 * the press is real and does something (see IslandKeys). Fixed keys (digits, Enter, Space, arrows) are only
 * live inside an exclusive Island scope and are not listed here.
 */
const inField = { ignoreInputs: false, capture: true, preventDefault: false, stopPropagation: false } as const;

export const appHotkeys = defineAppHotkeys({
  "candidates.next": {
    hotkey: "Tab",
    meta: { name: "Pick mode / next suggestion", group: "Candidates" },
    options: inField,
  },
  "candidates.previous": {
    hotkey: "Shift+Tab",
    meta: { name: "Previous suggestion", group: "Candidates" },
    options: inField,
  },
  "island.dismiss": {
    hotkey: "Escape",
    meta: { name: "Dismiss the Island (twice to learn a word)", group: "Island" },
    options: inField,
  },
});

declare module "@tanstack/react-hotkeys" {
  interface Register {
    appHotkeys: typeof appHotkeys;
  }
}
