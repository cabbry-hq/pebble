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
 * stopped and shows them. An answer that can't tell (none in sight any more, or they moved apart: a
 * zoom, lines wrapping anew) counts as one like any other: two of them agree.
 */
export function createFollow(probe: () => Promise<Shift | null>, hide: () => void, still: () => void) {
  /** Each run of the loop has a number: a run let go of stops at its next step. */
  let run = 0;
  let running = false;
  /** When the text was last said to move (a scroll event, a read finding it moved), and how many times it was. */
  let wokeAt = 0;
  let wakes = 0;

  async function loop(mine: number) {
    running = true;
    /** The last answer, and how many times the text had been said to move when it was asked. */
    let last: { at: string; wakes: number } | null = null;
    let changedAt = Date.now();
    // Each step checks it's still this run's after each wait: `stop` and `wake` change `run` meanwhile.
    for (;;) {
      const asked = wakes;
      const got = await probe();
      if (mine !== run) return;
      const now = Date.now();
      const at = got ? `${got.dx},${got.dy}` : "none";
      // Only answers asked since the text was last said to move count, each against the one before it.
      const fresh = asked === wakes;
      const agrees = last !== null && last.wakes === asked && last.at === at;
      if (!fresh || !agrees) changedAt = now;
      last = fresh ? { at, wakes: asked } : null;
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
      wakes++;
      hide();
      if (!running) void loop(++run);
    },
    /** Whether the Marks are hidden while the text moves: nothing else shows them meanwhile. */
    active: () => running,
    /** Stop following: the Marks were cleared, or are hidden until placed. */
    stop() {
      run++;
      running = false;
    },
  };
}
