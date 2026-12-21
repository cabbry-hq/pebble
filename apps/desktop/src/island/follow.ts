import type { Shift } from "./placing";

/** While the text moves, how often where it is now is asked. */
const EVERY_MS = 50;
/** Nothing said the text moved for this long... */
const QUIET_MS = 200;
/**
 * ...and the answers agreed this long: it has stopped. An app's accessibility tree (Chromium's,
 * every Electron app's) catches up with a scroll in batches, so two answers alike a frame apart
 * may be one stale answer twice; this outlasts a batch.
 */
const STABLE_MS = 200;

/**
 * Differs from the extension: its Marks are in the page and move with the text for free. Here the
 * text scrolls in another app, and where it is can only be asked, an answer from a moment before
 * by the time it comes: Marks drawn from it trail the text, a ghost of each one. So they hide as
 * soon as the text is said to move (`wake`, `hide`) and stay hidden while it moves. A few of them
 * are asked where they are (`probe`) until nothing has said the text moved for a while and the
 * answers asked since have agreed for a while: then `still` measures them all again where the text
 * stopped and shows them. When `probe` can't tell (none in sight any more, or they moved apart: a
 * zoom, lines wrapping anew), `lost` hides them until they're placed.
 */
export function createFollow(
  probe: () => Promise<Shift | null>,
  hide: () => void,
  lost: () => void,
  still: () => void,
) {
  /** Each run of the loop has a number: a run let go of stops at its next step. */
  let run = 0;
  let running = false;
  /** When the text was last said to move (a scroll event, a read finding it moved). */
  let wokeAt = 0;

  async function loop(mine: number) {
    running = true;
    let last: Shift | null = null;
    let changedAt = Date.now();
    // Each step checks it's still this run's after each wait: `stop` and `wake` change `run` meanwhile.
    for (;;) {
      const asked = Date.now();
      const got = await probe();
      if (mine !== run) return;
      if (!got) {
        running = false;
        return lost();
      }
      const now = Date.now();
      // An answer to a question asked before the text was last said to move tells nothing of where it went.
      const fresh = asked >= wokeAt;
      if (!fresh || !last || got.dx !== last.dx || got.dy !== last.dy) changedAt = now;
      last = fresh ? got : null;
      if (now - wokeAt >= QUIET_MS && now - changedAt >= STABLE_MS) {
        running = false;
        return still();
      }
      await new Promise((r) => setTimeout(r, EVERY_MS));
      if (mine !== run) return;
    }
  }

  return {
    /** The text moved, or is moving: the Marks hide until it holds still. */
    wake() {
      wokeAt = Date.now();
      hide();
      if (!running) void loop(++run);
    },
    /** Stop following: the Marks were cleared, or are hidden until placed. */
    stop() {
      run++;
      running = false;
    },
  };
}
