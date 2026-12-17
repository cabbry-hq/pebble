import type { NativeRect } from "~/native";

/** While Marks show, how often to ask which windows are in front of the box. */
const EVERY_MS = 250;

/**
 * Windows move, open and come forward without a key or a click in the box, so
 * while Marks show, which windows cover it is asked now and then. `heard` gets
 * each answer with what `stamp` said when it was asked, to drop one a placing
 * since overtook.
 */
export function watchCovers(
  ask: () => Promise<NativeRect[] | null>,
  heard: (got: NativeRect[] | null, asked: number) => void,
  stamp: () => number,
) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let asking = false;

  async function askNow() {
    if (asking) return;
    asking = true;
    const asked = stamp();
    const got = await ask();
    asking = false;
    heard(got, asked);
  }

  return {
    start() {
      timer ??= setInterval(() => void askNow(), EVERY_MS);
    },
    stop() {
      clearInterval(timer);
      timer = undefined;
    },
  };
}
