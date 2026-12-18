import type { IslandState } from "@/components/island/state";
import { composeCancel, passKey, type IslandKey } from "~/native";

/** What a key kept over Rewrites can do. */
export interface RewriteKeyActions {
  hide(): void;
  openSettings(): void;
  move(delta: number): void;
  apply(index: number): void;
  /** Open the Composer to refine them, its Instruction starting with `draft`; false when it can't. */
  refine(draft: string): boolean;
}

/**
 * Give the app a key the Island kept but can't use now (it hid meanwhile, or
 * the Connect note shows). A letter kept at the Rewrites level also started
 * keeping keys for a Composer (`keep` in keys.rs, `_press` in policy.js); with
 * none opening, that ends here, and what was kept since follows the letter.
 * A Composer that is opening keeps its keys, asked once the letter is back:
 * one may have opened (or a Charge been tapped) meanwhile.
 */
export async function giveBack(key: IslandKey, composerOpening: () => boolean) {
  await passKey(key).catch(() => {});
  if (key.key === "text" && !composerOpening()) await composeCancel().catch(() => {});
}

/**
 * Act on a key the hook kept while `st` shows, as the extension's Island
 * would: pick or move through Rewrites, start an Instruction by typing over
 * them, open Settings from the Connect note, or stop a Charge with Esc.
 * False when it means
 * nothing here, so the key goes back to the app.
 */
export function rewriteKey(st: IslandState, key: IslandKey, act: RewriteKeyActions): boolean {
  if (st.kind === "connect") {
    if (key.key === "esc") act.hide();
    else if (key.key === "enter") act.openSettings();
    else return false;
    return true;
  }
  if (st.kind === "generating" || st.kind === "charging") {
    if (key.key !== "esc") return false;
    // Esc stops a Charge; Rewrites on their way stay, and the app doesn't get the key either.
    if (st.kind === "charging") act.hide();
    return true;
  }
  if (st.kind !== "rewrites") return false;
  switch (key.key) {
    case "tab":
      act.move(key.shift ? -1 : 1);
      return true;
    case "up":
    case "down":
      act.move(key.key === "up" ? -1 : 1);
      return true;
    case "enter":
      act.apply(st.highlight);
      return true;
    case "digit":
      if (key.digit > st.rewrites.length) return false;
      act.apply(key.digit - 1);
      return true;
    case "esc":
      act.hide();
      return true;
    case "text":
      return act.refine(key.text);
    default:
      return false;
  }
}
