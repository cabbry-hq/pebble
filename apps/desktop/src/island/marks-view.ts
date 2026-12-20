import { MarksLayer, type PlacedMark } from "@/lib/marks/layer";
import type { Mark } from "@/lib/marks/types";
import { markCovers } from "~/native";
import type { MarkBoxes, NativeRect } from "~/native";
import { watchCovers } from "./covers";
import { regionOf, standAt } from "./placing";
import type { IslandStore } from "./store";

/** How far past the box a Mark may draw (an underline below the last line). */
const SPILL = 8;
const NO_COVERS: NativeRect[] = [];

/**
 * Where the desktop Marks are drawn: the shared `MarksLayer` in the Island's
 * window, over a stand-in for the box that clips them to the part on screen
 * and out from under the windows in front of it. `changed` hears Marks come
 * on show or all go; `current(asked)` says whether a placing numbered `asked`
 * is still the newest with Marks on show, as covers asked for before one are
 * dropped.
 */
export function createMarksView(
  store: IslandStore,
  changed: () => void,
  placings: () => number,
  current: (asked: number) => boolean,
) {
  const host = document.createElement("div");
  const layer = new MarksLayer(host.attachShadow({ mode: "open" }));
  /** Where the box is in this window: the layer clips the Marks to it. */
  const stand = document.createElement("div");
  Object.assign(stand.style, { position: "fixed", visibility: "hidden", pointerEvents: "none", margin: "0" });
  document.body.prepend(host, stand);

  let frame: NativeRect | null = null;
  /** The parts of the box other windows cover, or null when its window left the screen. */
  let covers: NativeRect[] | null = [];
  let visible = false;

  function show(placed: PlacedMark[], active: Mark | null) {
    layer.setStyle(store.get().prefs.markStyle);
    if (frame) standAt(stand, frame);
    layer.show(stand, placed);
    layer.setActive(active);
    layer.setHidden(false);
    cut();
    const now = placed.length > 0;
    if (now) coversWatch.start();
    else coversWatch.stop();
    if (now !== visible) {
      visible = now;
      changed();
    }
  }

  /** Draw only where no other window is in front of the box; the Island hears what is. */
  function cut() {
    // A tint stays inside its line, so it stops at the box: a line cut off at the bottom doesn't spill onto a status bar.
    layer.setRegion(regionOf(frame, covers, store.get().prefs.markStyle === "tint" ? 0 : SPILL));
    if ((covers ?? NO_COVERS) !== store.get().covers) store.set({ covers: covers ?? NO_COVERS });
  }

  const coversWatch = watchCovers(
    () => markCovers().catch(() => covers),
    (got, asked) => {
      // A placing since brought its own.
      if (!current(asked) || JSON.stringify(got) === JSON.stringify(covers)) return;
      covers = got;
      cut();
    },
    placings,
  );

  /** A measuring said where the box is and what covers it. */
  function measured(got: MarkBoxes) {
    frame = got.frame;
    covers = got.covers;
  }

  function clear() {
    coversWatch.stop();
    layer.clear();
    if (visible) {
      visible = false;
      changed();
    }
  }

  return {
    show,
    measured,
    clear,
    frame: () => frame,
    visible: () => visible,
    setActive: (mark: Mark | null) => layer.setActive(mark),
    setHidden: (hidden: boolean) => layer.setHidden(hidden),
    /** Draw the Marks moved by a scroll being followed (`follow.ts`). */
    nudge: (x: number, y: number) => layer.nudge(x, y),
    setStyle: () => layer.setStyle(store.get().prefs.markStyle),
  };
}
