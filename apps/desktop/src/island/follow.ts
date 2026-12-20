import type { Shift } from "./placing";

/** While the text moves, how often where it is now is asked: about a frame. */
const EVERY_MS = 16;
/** It held still this long, and nothing said it moved meanwhile: the Marks are measured again where it stopped. */
const STILL_MS = 150;

/**
 * Differs from the extension: its Marks are in the page and move with the text for free. Here the
 * text scrolls in another app, so while it moves, a few Marks on show are measured again about
 * every frame (`probe`: how far they moved since they were placed) and every Mark is drawn moved
 * by as much (`moved`), rather than hidden until the scroll is over. Once the text holds still,
 * `still` places them all again, which also brings the ones scrolled into sight. When `probe`
 * can't tell (none in sight any more, or they moved apart: a zoom, lines wrapping anew), `lost`
 * hides them until they're placed.
 */
export function createFollow(
  probe: () => Promise<Shift | null>,
  moved: (shift: Shift) => void,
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
      const got = await probe();
      if (mine !== run) return;
      if (!got) {
        running = false;
        return lost();
      }
      const now = Date.now();
      if (!last || got.dx !== last.dx || got.dy !== last.dy) {
        last = got;
        changedAt = now;
        moved(got);
      }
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
      if (!running) void loop(++run);
    },
    /** Stop following: the Marks were cleared, or are hidden until placed. */
    stop() {
      run++;
      running = false;
    },
  };
}
