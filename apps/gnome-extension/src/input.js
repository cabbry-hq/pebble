// GNOME's own input method, with Pebble in front of it.
//
// On Wayland every text box that takes typing hands its keys, the text around
// its caret and the caret's place to GNOME Shell's input method, which passes
// them on to IBus. Pebble installs a subclass of it in its place: each key
// goes past Pebble first (and may stop there), and everything else goes to
// IBus as before. The original stays where the on-screen keyboard looks for
// it, lent ours while Pebble is on (`lend`).

import Clutter from "gi://Clutter";
import GObject from "gi://GObject";
import { InputMethod } from "resource:///org/gnome/shell/misc/inputMethod.js";

const M = Clutter.ModifierType;
/** Any modifier at all, for whether the Charge key went down alone. */
const MODIFIERS =
  M.SHIFT_MASK | M.CONTROL_MASK | M.MOD1_MASK | M.MOD4_MASK | M.MOD5_MASK | M.SUPER_MASK | M.HYPER_MASK | M.META_MASK;
/** Modifiers that make a key a shortcut, which is the app's (AltGr, `MOD5`, types characters). */
const CHORD = M.CONTROL_MASK | M.MOD1_MASK | M.MOD4_MASK | M.SUPER_MASK | M.HYPER_MASK | M.META_MASK;

const NAMES = new Map([
  [Clutter.KEY_Tab, "tab"],
  [Clutter.KEY_ISO_Left_Tab, "tab"],
  [Clutter.KEY_Escape, "esc"],
  [Clutter.KEY_Return, "enter"],
  [Clutter.KEY_KP_Enter, "enter"],
  [Clutter.KEY_ISO_Enter, "enter"],
  [Clutter.KEY_BackSpace, "backspace"],
  [Clutter.KEY_space, "space"],
  [Clutter.KEY_KP_Space, "space"],
  [Clutter.KEY_Left, "left"],
  [Clutter.KEY_KP_Left, "left"],
  [Clutter.KEY_Right, "right"],
  [Clutter.KEY_KP_Right, "right"],
  [Clutter.KEY_Up, "up"],
  [Clutter.KEY_KP_Up, "up"],
  [Clutter.KEY_Down, "down"],
  [Clutter.KEY_KP_Down, "down"],
]);

/** Shift, Control, Caps Lock, Alt, Super, Hyper and the ISO level and group shifts. */
function modifierKey(sym) {
  return (
    (sym >= Clutter.KEY_Shift_L && sym <= Clutter.KEY_Hyper_R) ||
    (sym >= 0xfe01 && sym <= 0xfe13) ||
    sym === Clutter.KEY_Num_Lock
  );
}

/**
 * A key event as policy.js reads it (`Key` there).
 * @param {Clutter.Event} event
 * @param {number} chargeMask The modifier the Charge key sets, to tell it's still held.
 */
export function readKey(event, chargeMask) {
  const sym = event.get_key_symbol();
  const state = event.get_state();
  const unicode = event.get_key_unicode();
  const point = unicode ? unicode.codePointAt(0) : 0;
  const text = point >= 0x20 && point !== 0x7f ? unicode : "";
  let name = NAMES.get(sym) ?? (modifierKey(sym) ? "modifier" : "other");
  let digit;
  // Picks are 1 to 9, as on Windows and macOS: 0 goes on to the app.
  if (name === "other" && /^[1-9]$/.test(text)) {
    name = "digit";
    digit = Number(text);
  }
  return {
    code: event.get_key_code(),
    down: event.type() === Clutter.EventType.KEY_PRESS,
    name,
    digit,
    text: name === "other" || name === "digit" ? text : "",
    shift: (state & M.SHIFT_MASK) !== 0,
    chord: (state & CHORD) !== 0,
    alone: (state & MODIFIERS) === 0,
    chargeHeld: (state & chargeMask) !== 0,
    repeat: (event.get_flags() & Clutter.EventFlags.FLAG_REPEATED) !== 0,
  };
}

export const PebbleInput = GObject.registerClass(
  {
    Signals: {
      // The box, its text or its caret may have changed.
      "pebble-changed": {},
    },
  },
  class PebbleInput extends InputMethod {
    _init() {
      super._init();
      /** Pebble's answer for each key: true keeps it from the app. */
      this.decide = null;
      /** The caret, in the stage's (the screen's logical) pixels. */
      this.caret = null;
      this.clutterPurpose = Clutter.InputContentPurpose.NORMAL;
      this.clutterHints = 0;
      /** How many times the app has said what's around its caret. */
      this.reports = 0;
    }

    vfunc_filter_key_event(event) {
      try {
        if (this.decide?.(event)) return true;
      } catch (e) {
        // Whatever went wrong in Pebble, the key still reaches the app.
        console.error("Pebble:", e);
      }
      return super.vfunc_filter_key_event(event);
    }

    vfunc_focus_in(focus) {
      super.vfunc_focus_in(focus);
      this.emit("pebble-changed");
    }

    vfunc_focus_out() {
      super.vfunc_focus_out();
      this.caret = null;
      this.emit("pebble-changed");
    }

    vfunc_set_surrounding(text, cursor, anchor) {
      this.reports += 1;
      super.vfunc_set_surrounding(text, cursor, anchor);
      this.emit("pebble-changed");
    }

    vfunc_set_cursor_location(rect) {
      this.caret = { x: rect.get_x(), y: rect.get_y(), width: rect.get_width(), height: rect.get_height() };
      super.vfunc_set_cursor_location(rect);
      this.emit("pebble-changed");
    }

    vfunc_update_content_purpose(purpose) {
      this.clutterPurpose = purpose;
      super.vfunc_update_content_purpose(purpose);
      this.emit("pebble-changed");
    }

    vfunc_update_content_hints(hints) {
      this.clutterHints = hints;
      super.vfunc_update_content_hints(hints);
      this.emit("pebble-changed");
    }

    /** Let go of IBus, which GNOME's own input method keeps talking to. */
    release() {
      this.decide = null;
      this._cancellable?.cancel();
      this._context?.destroy?.();
      this._context = null;
    }
  },
);

/** What the on-screen keyboard (ui/keyboard.js) asks of `Main.inputMethod`. */
const LENT = [
  "commit",
  "delete_surrounding",
  "request_surrounding",
  "handleVirtualKey",
  "getSurroundingText",
  "hasPreedit",
  "update",
];

/**
 * While ours is the input method, the original (which GNOME's on-screen
 * keyboard holds) answers with ours. Returns the way back.
 */
export function lend(original, ours) {
  for (const name of LENT) original[name] = (...args) => ours[name](...args);
  for (const name of ["currentFocus", "contentPurpose"])
    Object.defineProperty(original, name, { configurable: true, get: () => ours[name] });
  const ids = [
    ours.connect("cursor-location-changed", (_ours, rect) => original.emit("cursor-location-changed", rect)),
    ours.connect("surrounding-text-set", () => original.emit("surrounding-text-set")),
    ours.connect("notify::content-purpose", () => original.notify("content-purpose")),
  ];
  return () => {
    for (const name of [...LENT, "currentFocus", "contentPurpose"]) delete original[name];
    for (const id of ids) ours.disconnect(id);
  };
}
