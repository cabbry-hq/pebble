import { isLinux } from "@/lib/keys";
import { MarksLayer, type PlacedMark } from "@/lib/marks/layer";
import type { Mark } from "@/lib/marks/types";
import { markCovers, markWatch } from "~/native";
import type { MarkBoxes, NativeRect } from "~/native";
import { watchCovers } from "./covers";
import { regionOf, type Shift, standAt } from "./placing";
import type { IslandStore } from "./store";

/** How far past the box a Mark may draw (an underline below the last line). */
const SPILL = 8;
const NO_COVERS: NativeRect[] = [];
/**
 * How long after the text last moved a Mark new on show plays its entrance. Sooner, it was
 * scrolled into sight, not found: it shows at once, as the extension's (placed out of sight) do.
 */
const ENTER_AFTER_MOVE_MS = 1000;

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
  /** How far the Marks are drawn from where they were measured (`nudge`). */
  let shift: Shift = { dx: 0, dy: 0 };
  /** When the text last moved under the Marks (a scroll followed, or Marks hidden until placed). */
  let movedAt = -Infinity;

  function show(placed: PlacedMark[], active: Mark | null) {
    layer.setStyle(store.get().prefs.markStyle);
    if (frame) standAt(stand, frame);
    layer.show(stand, placed, performance.now() - movedAt > ENTER_AFTER_MOVE_MS);
    layer.setActive(active);
    layer.setHidden(false);
    cut();
    const now = placed.length > 0;
    if (now) coversWatch.start();
    else coversWatch.stop();
    watch(now);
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
  /** Whether Rust was told Marks are on show. */
  let watching = false;

  /**
   * Differs from the extension: its Marks move with the page. On Linux nothing hears a wheel turned
   * over another app's window, so while Marks show, Rust looks often whether their text moved and
   * tells "moving". Windows' hook and macOS's tap hear the wheel themselves.
   */
  function watch(on: boolean) {
    if (!isLinux || on === watching) return;
    watching = on;
    void markWatch(on).catch(() => {});
  }

  function nudge(to: Shift) {
    shift = to;
    layer.nudge(to.dx, to.dy);
  }

  /** A measuring said where the box is and what covers it. */
  function measured(got: MarkBoxes) {
    frame = got.frame;
    covers = got.covers;
  }

  function clear() {
    coversWatch.stop();
    watch(false);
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
    setHidden(hidden: boolean) {
      if (hidden) movedAt = performance.now();
      layer.setHidden(hidden);
    },
    /** Draw the Marks moved by a scroll being followed (`follow.ts`); 0, 0 once measured again. */
    nudge: (x: number, y: number) => nudge({ dx: x, dy: y }),
    /** How far the Marks are drawn from where they were measured. */
    shift: () => shift,
    /** Draw the Marks moved by `to`, shown or kept hidden while the text moves (`follow.ts`). */
    follow(to: Shift, shown: boolean) {
      movedAt = performance.now();
      nudge(to);
      layer.setHidden(!shown);
    },
    setStyle: () => layer.setStyle(store.get().prefs.markStyle),
  };
}
