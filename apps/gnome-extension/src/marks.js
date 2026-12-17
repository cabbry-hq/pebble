// What the app needs from GNOME Shell to draw Marks: which box has the
// keyboard and where its window is, and what other windows sit in front of it.
// The app asks the box itself for its words and where they are, over the
// accessibility bus: every such call waits on the app, and here it would hold
// up the whole screen.

import Meta from "gi://Meta";
import Mtk from "gi://Mtk";
import { appId } from "./field.js";

/**
 * The box Marks are for, with its window's place relative to `monitor` (the
 * Island's), or null when there's none Pebble works in or the app doesn't say.
 * @param {import("./caret.js").Caret} caret
 * @param {{x: number, y: number}} monitor
 */
export function boxOf(caret, monitor) {
  const window = global.display.focus_window;
  if (!window || !monitor) return null;
  const found = caret.box(window);
  if (!found) return null;
  const { area, origin } = found;
  return {
    app: appId(window),
    pid: found.pid,
    path: found.path,
    scale: found.scale,
    window: { left: area.x - monitor.x, top: area.y - monitor.y, width: area.width, height: area.height },
    // Where the app's places count from, and whether a character's count from its page (`caret.js`).
    origin: { left: origin.x - monitor.x, top: origin.y - monitor.y },
    page: found.page,
  };
}

/**
 * The parts of `frame` (relative to `monitor`) other windows cover, in front
 * of the focused one; null when that window is no longer on screen, so no
 * Mark shows.
 * @param {{left: number, top: number, width: number, height: number}} frame
 * @param {{x: number, y: number}} monitor
 * @param {(window: object) => boolean} own Pebble's own windows, which cover nothing.
 */
export function coversOf(frame, monitor, own) {
  const focus = global.display.focus_window;
  if (!focus || !monitor || focus.minimized || !focus.showing_on_its_workspace()) return null;
  const area = new Mtk.Rectangle({
    x: Math.round(frame.left + monitor.x),
    y: Math.round(frame.top + monitor.y),
    width: Math.round(frame.width),
    height: Math.round(frame.height),
  });
  const workspace = global.workspace_manager.get_active_workspace();
  const stacked = global.display.sort_windows_by_stacking(workspace.list_windows());
  const above = stacked.slice(stacked.indexOf(focus) + 1);
  const covers = [];
  for (const window of above) {
    if (own(window) || window.minimized || !window.showing_on_its_workspace()) continue;
    if (window.get_window_type() === Meta.WindowType.DESKTOP) continue;
    const [meets, part] = window.get_frame_rect().intersect(area);
    if (!meets) continue;
    covers.push({ left: part.x - monitor.x, top: part.y - monitor.y, width: part.width, height: part.height });
  }
  return covers;
}
