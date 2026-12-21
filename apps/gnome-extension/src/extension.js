// Pebble for GNOME: what the Pebble app needs from GNOME Shell on Wayland,
// where an app may neither watch the keyboard nor place its own windows.
// See README.md for how the parts fit.

import Clutter from "gi://Clutter";
import GLib from "gi://GLib";
import St from "gi://St";
import { Extension } from "resource:///org/gnome/shell/extensions/extension.js";
import * as Main from "resource:///org/gnome/shell/ui/main.js";
import { Caret } from "./caret.js";
import { Rewrites, replace, type } from "./edit.js";
import { appId, readField, workIn } from "./field.js";
import { lend, PebbleInput, readKey } from "./input.js";
import { Island } from "./island.js";
import { Link } from "./link.js";
import { boxOf, coversOf } from "./marks.js";
import { Keys, LEVELS, NONE } from "./policy.js";
import { Selection } from "./selection.js";

/** XKB keycodes (Linux's plus 8) of each Charge key the app's setting names, and the modifier each sets. */
const CHARGE = {
  Alt: { codes: [64, 108], mask: Clutter.ModifierType.MOD1_MASK },
  AltRight: { codes: [108], mask: Clutter.ModifierType.MOD1_MASK },
  Control: { codes: [37, 105], mask: Clutter.ModifierType.CONTROL_MASK },
};

/** How long a change settles before the box is read: a burst of keys is read once. */
const SETTLE_MS = 15;
/** After a key reaches the app, the box is read once the app has taken it... */
const AFTER_KEY_MS = 35;
/** ...and once more a little later, for an app slow to say. */
const CONFIRM_MS = 120;
/** How long a window that takes the keyboard back has to say what's around its caret before it's asked (`_ask`). */
const ASK_MS = 150;
/** How long each step of asking waits for the app's answer, and how often it looks. */
const ANSWER_MS = 300;
const LOOK_MS = 10;

export default class PebbleExtension extends Extension {
  enable() {
    this._backend = global.stage.context?.get_backend?.() ?? Clutter.get_default_backend();
    this._im = new PebbleInput();
    this._keys = new Keys({
      onKept: (key) => this._kept(key),
      onCharge: (event) => this._link.tell("Charge", event),
    });
    // The caret's tracker comes after: by the time a Rewrite asks, it's there.
    this._selection = new Selection(() => this._caret?.selects(global.display.focus_window) ?? null);
    this._rewrites = new Rewrites(this._selection);
    /** The app's report count when a key last reached it; null once it has said what changed. */
    this._unsaid = null;
    this._island = new Island();
    this._monitor = null;
    // GTK's word to the input method of where its caret is lags; its accessibility tree's doesn't.
    this._caret = new Caret(() => this._readIn(SETTLE_MS));
    this._charge = { codes: [], mask: 0 };
    this._off = [];
    /** The box last read (null where Pebble stays out), and as sent to the app, and its number. */
    this._box = null;
    this._last = "null";
    this._field = 0;
    this._timers = new Set();
    // Turned off and on again (as the screen locks and unlocks): no read is still due.
    this._due = undefined;
    this._dueId = 0;
    this._confirmId = 0;
    /** The kept keys as GNOME read them, so one given back reaches the app as it was. */
    this._raw = new Map();
    this._link = new Link(this._handlers());

    this._im.decide = (event) => this._decide(event);
    this._im.connectObject("pebble-changed", () => this._readIn(SETTLE_MS), this);
    global.display.connectObject("notify::focus-window", () => this._focusMoved(), this);
    // A screen plugged in, taken away or moved: the Island's monitor and every place on it are told again.
    Main.layoutManager.connectObject("monitors-changed", () => this._screensMoved(), this);
    global.display.connectObject("workareas-changed", () => this._screensMoved(), this);
    this._giveBack = lend(Main.inputMethod, this._im);
    this._backend.set_input_method(this._im);
  }

  disable() {
    this._backend.set_input_method(Main.inputMethod);
    this._giveBack();
    this._im.disconnectObject(this);
    global.display.disconnectObject(this);
    Main.layoutManager.disconnectObject(this);
    this._im.release();
    for (const id of this._timers) GLib.source_remove(id);
    this._link.destroy();
    this._island.destroy();
    this._caret.destroy();
    this._caret = null;
    this._selection.destroy();
    this._selection = null;
    this._im = null;
    this._keys = null;
    this._link = null;
    this._island = null;
    this._rewrites = null;
    this._timers = null;
    this._raw = null;
  }

  /** What each request from the app does (`Link`'s methods). */
  _handlers() {
    return {
      linked: (pid) => {
        this._island.setApp(pid);
        this._keys.raise(NONE, 0);
        this._keys.finishCompose();
        this._box = null;
        this._last = "null";
        this._monitor = null;
        if (pid) this._readIn(0);
      },
      SetLevel: (level, count, field) => {
        const n = LEVELS[level] ?? NONE;
        // Only for the box the app heard about last; lowering always holds.
        if (n === NONE || field === this._field) this._keys.raise(n, count);
      },
      SetCharge: (key, off) => {
        this._charge = CHARGE[key] ?? { codes: [], mask: 0 };
        this._off = off;
        this._keys.setCharge(this._charge.codes, this._chargeable(this._box));
      },
      StartCompose: () => this._keys.startCompose(),
      FinishCompose: () => this._keys.finishCompose(),
      Replace: (edit) => this._wrote(replace(this._im, JSON.parse(edit), this._stale())),
      Capture: async (limit) => JSON.stringify(await this._rewrites.capture(this._im, limit, this._stale())),
      Apply: async (id, text, insert) =>
        this._wrote(await this._rewrites.apply(this._im, Number(id), text, insert, this._stale())),
      Type: (text) => this._wrote(type(this._im, text)),
      PassKey: (key) => this._pass(key),
      Copy: (text) => St.Clipboard.get_default().set_text(St.ClipboardType.CLIPBOARD, text),
      FocusIsland: () => this._island.focus(),
      ReleaseIsland: (back) => this._island.release(back),
      // Only a box Pebble works in: not a browser, a terminal or a password.
      Box: () => JSON.stringify(this._monitor ? boxOf(this._caret, this._monitor) : null),
      HoldsIsland: () => this._island.holds,
      ShowIsland: (shown) => this._island.show(shown),
      Covers: (frame) =>
        JSON.stringify(coversOf(JSON.parse(frame), this._monitor, (window) => this._island.own(window))),
    };
  }

  /** Pebble's answer for a key on its way to the focused box: true keeps it from the app. */
  _decide(event) {
    const key = readKey(event, this._charge.mask);
    // No box to work in: keys are the app's, but the repeats and release of a press kept before the box went are kept too.
    if (!this._link.app || this._box === null) return this._keys.finishKept(key);
    // While a keyboard for another language is mid-word, its keys are its own (but a kept press's repeats).
    if (this._im.hasPreedit() && key.down) return this._keys.finishKept(key);
    // As pressed, for `_kept` to keep should the Island give it back.
    this._pressed = { keyval: event.get_key_symbol(), code: key.code, state: event.get_state() };
    const kept = this._keys.decide(key);
    if (!kept && key.down && key.name !== "modifier") {
      this._unsaid = this._im.reports;
      this._afterKey();
    }
    return kept;
  }

  /**
   * A key reached the app and it hasn't said what's around its caret since:
   * the caret may have moved without a word (GTK's Home, End and Ctrl+A).
   */
  _stale() {
    if (this._unsaid !== null && this._im.reports !== this._unsaid) this._unsaid = null;
    return this._unsaid !== null;
  }

  _kept(key) {
    if (this._pressed) this._raw.set(JSON.stringify(key), this._pressed);
    this._link.tell("Kept", key);
  }

  /** Give the app a key the Island kept but had no use for after all, as it was pressed. */
  _pass(key) {
    const raw = this._raw.get(key);
    if (!raw) return;
    const time = global.get_current_time();
    this._im.forward_key(raw.keyval, raw.code, raw.state, time, true);
    this._im.forward_key(raw.keyval, raw.code, raw.state, time, false);
  }

  /** A write went through: the box is read again, as after a key. */
  _wrote(error) {
    if (!error) this._afterKey();
    return error;
  }

  _afterKey() {
    this._readIn(AFTER_KEY_MS);
    if (this._confirmId) {
      GLib.source_remove(this._confirmId);
      this._timers.delete(this._confirmId);
    }
    this._confirmId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, CONFIRM_MS, () => {
      this._timers.delete(this._confirmId);
      this._confirmId = 0;
      this._read();
      return GLib.SOURCE_REMOVE;
    });
    this._timers.add(this._confirmId);
  }

  _focusMoved() {
    // Alt+Tab goes past the input method: the Alt seen going down wasn't a Charge.
    this._keys.spoilCharge();
    this._unsaid = null;
    this._readIn(SETTLE_MS);
    const win = global.display.focus_window;
    this._later(ASK_MS, () => this._ask(win));
  }

  /**
   * A page in Chromium (Chrome, every Electron app) that takes the keyboard
   * back says nothing of its box until its caret or text changes, so until
   * the writer types or clicks there's no box: no Marks, no Charge. Its caret
   * is moved one character and back through its accessibility tree, each
   * step once the app has told of the one before; until it tells of the last,
   * the box is out of date, and nothing is written into it by position.
   */
  _ask(win) {
    // Only a box Pebble works in, that hasn't said (a browser's caret is never moved).
    if (!this._link.app || !win || workIn(this._im, this._island) !== win) return;
    // And only while a Charge could start there: Pebble on, with Rewrites, and not off in this app.
    if (!this._charge.codes.length || this._off.includes(appId(win))) return;
    if (this._im.getSurroundingText()[0] != null) return;
    const back = this._caret.nudge(win);
    if (!back) return;
    this._whenTold(win, () => {
      back();
      // Gone elsewhere meanwhile, the box back there is put right all the same.
      if (win === global.display.focus_window) this._unsaid = this._im.reports;
    });
  }

  /** Call `then` once the app has said what's around its caret again, or the keyboard went elsewhere, or after a while. */
  _whenTold(win, then) {
    const reports = this._im.reports;
    const until = GLib.get_monotonic_time() / 1000 + ANSWER_MS;
    const look = () => {
      const waiting = this._im.reports === reports && win === global.display.focus_window;
      if (waiting && GLib.get_monotonic_time() / 1000 < until) return GLib.SOURCE_CONTINUE;
      then();
      return GLib.SOURCE_REMOVE;
    };
    this._later(LOOK_MS, look);
  }

  /** Run `fn` in `ms`, and again each `ms` while it returns `GLib.SOURCE_CONTINUE`; gone when the extension is. */
  _later(ms, fn) {
    const id = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      const again = fn() === GLib.SOURCE_CONTINUE;
      if (!again) this._timers?.delete(id);
      return again;
    });
    this._timers.add(id);
  }

  _screensMoved() {
    // Sent again even if it reads the same: where it is on the screen may not be.
    this._last = "";
    this._readIn(0);
  }

  /** Read the box `ms` from now, unless a read is already due by then. */
  _readIn(ms) {
    const at = GLib.get_monotonic_time() / 1000 + ms;
    if (this._due !== undefined && this._due <= at) return;
    if (this._dueId) {
      GLib.source_remove(this._dueId);
      this._timers.delete(this._dueId);
    }
    this._due = at;
    this._dueId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => {
      this._timers.delete(this._dueId);
      this._dueId = 0;
      this._due = undefined;
      this._read();
      return GLib.SOURCE_REMOVE;
    });
    this._timers.add(this._dueId);
  }

  /** Read the box and tell the app if it changed; unchanged, what the Island shows still holds. */
  _read() {
    if (!this._link.app) return;
    const box = readField(this._im, this._island, this._caret);
    // Out of date, the box isn't offered to the app (no Candidates for text it no longer
    // has), but it's still there: a Charge can start in it, as after Ctrl+A.
    const stale = box !== null && this._stale();
    const sent = JSON.stringify([box, stale]);
    if (sent === this._last) {
      this._keys.sameField();
      return;
    }
    this._box = box;
    this._last = sent;
    this._field += 1;
    this._keys.newField();
    this._keys.setChargeable(this._chargeable(box));
    if (box?.monitor) this._island.cover(box.monitor);
    // The monitor the Island covers, which Marks are placed relative to; none where Pebble stays out.
    this._monitor = box?.monitor ?? null;
    this._link.tell("Field", { seq: this._field, field: stale ? null : box, stale: stale ? box : null });
  }

  _chargeable(field) {
    return field !== null && !this._off.includes(field.app);
  }
}
