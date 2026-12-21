import type { Shift } from "./placing";

/** While the text moves, how often where it is now is asked: about a frame. */
const EVERY_MS = 16;
/** It held still this long, and nothing said it moved meanwhile: the Marks are measured again where it stopped. */
const STILL_MS = 150;

/** Where the Marks are drawn: how far from where they were measured, and moving them. */
export interface Drawn {
  shift(): Shift;
  /** Draw them moved by `to`, shown, or hidden while the text moves. */
  follow(to: Shift, shown: boolean): void;
}

/**
 * Differs from the extension: its Marks are in the page and move with the text for free. Here the
 * text scrolls in another app, and where it is can only be asked, an answer a few frames old by
 * the time it comes: Marks drawn from it trail the text, a ghost of each one. So they hide as soon
 * as the text is said to move. While it moves, a few of them are measured again about every frame
 * (`probe`: how far they moved since they were placed), and all are drawn moved by as much but
 * shown only once two answers agree: the text has stopped, and they show where it stopped a frame
 * or two later, with nothing to measure again. A turn of the wheel that moved nothing shows them
 * at the first answer. Once the text holds still a while, `still` places them all again, which
 * also brings the ones scrolled into sight. When `probe` can't tell (none in sight any more, or
 * they moved apart: a zoom, lines wrapping anew), `lost` hides them until they're placed.
 */
export function createFollow(probe: () => Promise<Shift | null>, drawn: Drawn, lost: () => void, still: () => void) {
  /** Each run of the loop has a number: a run let go of stops at its next step. */
  let run = 0;
  let running = false;
  /** When the text was last said to move (a scroll event, a read finding it moved). */
  let wokeAt = 0;

  async function loop(mine: number) {
    running = true;
    let last = drawn.shift();
    let changedAt = Date.now();
    // Each step checks it's still this run's after each wait: `stop` and `wake` change `run` meanwhile.
    for (;;) {
      const got = await probe();
      if (mine !== run) return;
      if (!got) {
        running = false;
        return lost();
      }
      const now = Date.now();
      const settled = got.dx === last.dx && got.dy === last.dy;
      if (!settled) changedAt = now;
      last = got;
      drawn.follow(got, settled);
      if (now - Math.max(changedAt, wokeAt) >= STILL_MS) {
        running = false;
        return still();
      }
      await new Promise((r) => setTimeout(r, EVERY_MS));
      if (mine !== run) return;
    }
  }

  return {
    /** The text moved, or is moving: follow it until it holds still. */
    wake() {
      wokeAt = Date.now();
      // Drawn where the text was, the Marks would trail it: hidden until it's found where it went.
      drawn.follow(drawn.shift(), false);
      if (!running) void loop(++run);
    },
    /** Stop following: the Marks were cleared, or are hidden until placed. */
    stop() {
      run++;
      running = false;
    },
  };
}
