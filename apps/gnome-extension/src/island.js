// The Island's window: Pebble's transparent, click-through overlay, which on
// Wayland can't place itself. The extension finds it among the Pebble app's
// windows, keeps it above the rest and out of Alt+Tab and the overview, moves
// it onto the monitor with the caret, and hands it the keyboard for the
// Composer and back again.
//
// The app maps the Island once and the extension shows and hides it from
// then on (`holds`): a window mapped again is a new one, which GNOME puts at
// the screen's corner, not on the caret's monitor. GNOME 49 and later let it
// be a dock, which never takes the keyboard as it maps and may cover the top
// bar. Before that a window takes the keyboard as it maps, and the extension
// gives it straight back.

import Meta from "gi://Meta";

/** The Island window's title (`lib.rs`). */
const TITLE = "Pebble Island";

/** Whether this GNOME can make the Island a dock (49 and later). */
const DOCKS = typeof Meta.Window.prototype.set_type === "function";

export class Island {
  constructor() {
    /** The Pebble app's process; 0 while none is linked. */
    this._pid = 0;
    this._window = null;
    /** The window the Composer took the keyboard from. */
    this._before = null;
    /** Whether the extension shows and hides the Island; an app from before asks (`HoldsIsland`). */
    this.holds = true;
    this._shown = false;
    /** The monitor the Island covers (its origin), kept for a window adopted after it was asked. */
    this._area = null;
    /** Started (as the screen unlocks) with a window focused: the one to give the keyboard back to. */
    this._lastFocus = global.display.focus_window;
    this._composing = false;
    global.display.connectObject(
      "window-created",
      (_display, window) => this._adopt(window),
      "notify::focus-window",
      () => this._focusMoved(),
      this,
    );
  }

  /**
   * Where the Island's window sits on monitor `index` (geometry `area`): its
   * origin, which the Island's pixels count from. A dock covers the monitor;
   * another window keeps out of the top bar, in the work area.
   */
  origin(index, area) {
    if (DOCKS) return { x: area.x, y: area.y };
    const work = global.workspace_manager.get_active_workspace().get_work_area_for_monitor(index);
    return { x: work.x, y: work.y };
  }

  /** Show or hide the held Island (`holds`). */
  show(shown) {
    this._shown = shown;
    this._applyShown();
  }

  _applyShown() {
    const actor = this._window?.get_compositor_private();
    if (actor && actor.visible !== this._shown) actor.visible = this._shown;
  }

  _focusMoved() {
    const now = global.display.focus_window;
    if (!now) return;
    if (now !== this._window) {
      this._lastFocus = now;
      return;
    }
    // An Island that took the keyboard as it mapped gives it back; the Composer asks for it (`focus`).
    if (!DOCKS && !this._composing && this._lastFocus?.get_compositor_private()) {
      this._lastFocus.activate(global.get_current_time());
    }
  }

  /** The Pebble app now linked (0: none): its windows are its own, and one of them is the Island. */
  setApp(pid) {
    this._pid = pid;
    // Pebble gone (or the extension turning off): nothing would hide the Island it left up.
    if (!pid) this.show(false);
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
    // GNOME puts a dock where the app asked, the screen's corner: it goes where the caret is.
    window.connectObject("shown", () => this._place(), this);
    this._place();
    // GNOME shows a window's actor as it maps, and again after its map animation.
    const actor = window.get_compositor_private();
    actor?.connectObject("notify::visible", () => this._applyShown(), this);
    this._applyShown();
  }

  _forget() {
    this._window?.get_compositor_private()?.disconnectObject(this);
    this._window?.disconnectObject(this);
    this._window = null;
    this._before = null;
  }

  /** Cover the monitor with `area`'s origin, now or once the window is there; the app sizes the window itself. */
  cover(area) {
    if (!area) return;
    this._area = { x: area.x, y: area.y };
    this._place();
  }

  /** Put the window where it was asked to be (`cover`). */
  _place() {
    const window = this._window;
    const area = this._area;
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
    this._composing = true;
    window.activate(global.get_current_time());
    return true;
  }

  /** Give the keyboard back to the window the Composer came from (`back`), or leave it where it is. */
  release(back) {
    const before = this._before;
    this._before = null;
    this._composing = false;
    if (back && before && before.get_compositor_private() && global.display.focus_window === this._window) {
      before.activate(global.get_current_time());
    }
  }

  destroy() {
    // Turned off (as the screen locks) with the Island up: nothing would ever hide it.
    this.show(false);
    this._window?.get_compositor_private()?.disconnectObject(this);
    global.display.disconnectObject(this);
    for (const actor of global.get_window_actors()) actor.meta_window.disconnectObject(this);
    this._window = null;
    this._before = null;
  }
}
