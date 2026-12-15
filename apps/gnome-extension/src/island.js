// The Island's window: Pebble's transparent, click-through overlay, which on
// Wayland can't place itself. The extension finds it among the Pebble app's
// windows, keeps it above the rest and out of Alt+Tab and the overview, moves
// it onto the monitor with the caret, and hands it the keyboard for the
// Composer and back again.

import Meta from "gi://Meta";

/** The Island window's title (`lib.rs`). */
const TITLE = "Pebble Island";

export class Island {
  constructor() {
    /** The Pebble app's process; 0 while none is linked. */
    this._pid = 0;
    this._window = null;
    /** The window the Composer took the keyboard from. */
    this._before = null;
    global.display.connectObject("window-created", (_display, window) => this._adopt(window), this);
  }

  /** The Pebble app now linked (0: none): its windows are its own, and one of them is the Island. */
  setApp(pid) {
    this._pid = pid;
    this._forget();
    if (pid) for (const actor of global.get_window_actors()) this._adopt(actor.meta_window);
  }

  /** One of the linked Pebble app's windows: Pebble never reads or writes its own boxes. */
  own(window) {
    return this._pid !== 0 && window.get_pid() === this._pid;
  }

  _adopt(window) {
    if (!this.own(window)) return;
    // The title can come after the window does.
    window.connectObject("notify::title", () => this._check(window), this);
    this._check(window);
  }

  _check(window) {
    if (window === this._window || window.get_title() !== TITLE) return;
    this._window = window;
    window.connectObject("unmanaged", () => this._forget(), this);
    // A dock never takes the keyboard as it shows (the app being written in keeps it), sits
    // above the apps, and may cover the top bar's height as the Island's overlay must.
    window.set_type?.(Meta.WindowType.DOCK);
    // GNOME 50 and later; before that the Island shows in Alt+Tab and the overview.
    window.hide_from_window_list?.();
    window.make_above();
    window.stick();
  }

  _forget() {
    this._window?.disconnectObject(this);
    this._window = null;
    this._before = null;
  }

  /** Cover the monitor with `area`'s origin; the app sizes the window itself. */
  cover(area) {
    const window = this._window;
    if (!window || !area) return;
    const frame = window.get_frame_rect();
    if (frame.x !== area.x || frame.y !== area.y) window.move_frame(false, area.x, area.y);
    if (!window.is_above()) window.make_above();
  }

  /** Give the Island the keyboard (the Composer), remembering whose it was. */
  focus() {
    const window = this._window;
    if (!window) return false;
    const now = global.display.focus_window;
    if (now && now !== window) this._before = now;
    window.activate(global.get_current_time());
    return true;
  }

  /** Give the keyboard back to the window the Composer came from (`back`), or leave it where it is. */
  release(back) {
    const before = this._before;
    this._before = null;
    if (back && before && before.get_compositor_private() && global.display.focus_window === this._window) {
      before.activate(global.get_current_time());
    }
  }

  destroy() {
    global.display.disconnectObject(this);
    for (const actor of global.get_window_actors()) actor.meta_window.disconnectObject(this);
    this._window = null;
    this._before = null;
  }
}
