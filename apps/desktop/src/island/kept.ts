import type { IslandState } from "@/components/island/state";
import type { IslandStore } from "./store";

/**
 * A Rewrite while the writer is somewhere else (another app, or no text box):
 * it goes on off the Island, and comes back when they're in its app again.
 * Differs from the extension, which ends it when focus leaves the field: an
 * app switch is quick on a desktop, and the Rewrite is worth coming back to.
 */
export function createKept(store: IslandStore, message: (text: string, tone: "error" | "info") => void) {
  /** The Rewrite as it stands, off the Island. */
  let kept: IslandState | null = null;

  /** Put `next` on the Island, or keep it too while the writer is away. */
  const show = (next: IslandState) => {
    if (kept) kept = next;
    else if (next.kind === "message") message(next.text, next.tone);
    else store.set({ state: next });
  };

  return {
    show,
    /** Where the Rewrite stands, on the Island or off it. */
    state: () => kept ?? store.get().state,
    /** Whether one is kept. */
    any: () => kept !== null,
    /** Take what the Island shows off it, and keep it. */
    keep() {
      kept = store.get().state;
      store.set({ state: { kind: "hidden" } });
    },
    /** Put the kept one back on the Island, which is hidden. */
    restore() {
      const back = kept;
      kept = null;
      if (back) show(back);
    },
    drop() {
      kept = null;
    },
  };
}

export type Kept = ReturnType<typeof createKept>;
