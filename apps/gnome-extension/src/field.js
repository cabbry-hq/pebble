// The focused text box as the app hears it: which app, the text around the
// caret, and where the caret is on its monitor.

import Clutter from "gi://Clutter";
import Mtk from "gi://Mtk";
import Shell from "gi://Shell";
import { stayOut } from "./stay-out.js";
import { utf16 } from "./text.js";

const P = Clutter.InputContentPurpose;
const H = Clutter.InputContentHintFlags;
/** Boxes Pebble stays out of: passwords and PINs, and terminals, whose text is commands. */
const KEPT_OUT = new Set([P.PASSWORD, P.PIN, P.TERMINAL].filter((p) => p !== undefined));
const SECRET = H.SENSITIVE_DATA | H.HIDDEN_TEXT;

/**
 * The box with the keyboard, or null where Pebble has nothing to do: none,
 * one in GNOME Shell itself (the overview's search), Pebble's own windows,
 * a secret or a terminal, an app Pebble stays out of (a browser), or one that
 * doesn't share its text.
 * @param {import("./input.js").PebbleInput} im
 * @param {(window: object) => boolean} own
 * @param {import("./caret.js").Caret} caret
 */
export function readField(im, own, caret) {
  const focus = im.currentFocus;
  // Only an app's box: GNOME's own entries (search, dialogs) are another kind of focus.
  if (!focus || focus.constructor.$gtype.name !== "MetaWaylandTextInputFocus") return null;
  const win = global.display.focus_window;
  if (!win || own(win)) return null;
  if (KEPT_OUT.has(im.clutterPurpose) || (im.clutterHints & SECRET) !== 0) return null;
  const app = Shell.WindowTracker.get_default().get_window_app(win);
  // Browsers have Pebble's browser extension; the rest hold no prose (`stay-out.js`).
  if (stayOut([app?.get_id(), win.get_sandboxed_app_id?.(), win.get_wm_class(), win.get_wm_class_instance()])) {
    return null;
  }
  const [text, cursor, anchor] = im.getSurroundingText();
  if (text === null || text === undefined || im.hasPreedit()) return null;
  const id = (app?.get_id() ?? win.get_wm_class() ?? "").replace(/\.desktop$/, "");
  return {
    app: id,
    appName: app?.get_name() ?? win.get_wm_class() ?? "",
    title: win.get_title() ?? "",
    text,
    cursor: utf16(text, cursor),
    anchor: utf16(text, anchor),
    ...placed(where(im, win, caret, text, cursor)),
  };
}

/** The letters, digits and apostrophes the text ends with: the word being written. */
const WORD_END = /[\p{L}\p{M}\p{N}'’]*$/u;

/**
 * The caret and the word before it on the stage: as the app's accessibility
 * tree says, or else where the app told the input method, for both.
 */
function where(im, win, caret, text, cursor) {
  const before = Array.from(text).slice(0, cursor).join("");
  const word = Array.from(before.match(WORD_END)?.[0] ?? "").length;
  const told = caret.read(win, word);
  if (told) return told;
  return im.caret ? { caret: im.caret, word: im.caret } : null;
}

/** The caret and word relative to their monitor, and the monitor, in logical pixels (the overlay's CSS pixels). */
function placed(at) {
  if (!at) return { caret: null, word: null, monitor: null };
  const { caret, word } = at;
  const rect = new Mtk.Rectangle({
    x: Math.round(caret.x),
    y: Math.round(caret.y),
    width: 1,
    height: Math.max(1, Math.round(caret.height)),
  });
  const index = global.display.get_monitor_index_for_rect(rect);
  if (index < 0) return { caret: null, word: null, monitor: null };
  const area = global.display.get_monitor_geometry(index);
  const local = (r) => ({ left: r.x - area.x, top: r.y - area.y, height: r.height });
  return {
    caret: local(caret),
    word: local(word),
    monitor: { index, x: area.x, y: area.y, width: area.width, height: area.height },
  };
}
