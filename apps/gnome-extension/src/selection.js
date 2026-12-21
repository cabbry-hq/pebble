// Whether the focused app has text selected. Apps say where their selection
// is through the input method, but not always: GTK says nothing after Ctrl+A
// or Home and End. What's selected is also the "primary selection" (the text
// a middle click pastes), which GTK and Chrome set while text is selected and
// clear once it isn't. Made since the window took the keyboard, it's that
// window's; but Chromium (Chrome, every Electron app) claims it again as its
// window takes the keyboard back, for whatever was last selected anywhere in
// it (a reply in a chat), so the box's own accessibility tree has the last word.

import GLib from "gi://GLib";
import Meta from "gi://Meta";
import St from "gi://St";

export class Selection {
  /** @param {() => boolean | null} said Whether the focused box has text selected, as its app says; null when it doesn't. */
  constructor(said) {
    this._said = said;
    /** When the primary selection last changed hands, and when the keyboard last moved to another window (ms). */
    this._changedAt = 0;
    this._owned = false;
    this._focusedAt = 0;
    global.display.get_selection().connectObject(
      "owner-changed",
      (_selection, type, source) => {
        if (type !== Meta.SelectionType.SELECTION_PRIMARY) return;
        this._changedAt = GLib.get_monotonic_time() / 1000;
        this._owned = source !== null;
      },
      this,
    );
    global.display.connectObject(
      "notify::focus-window",
      () => (this._focusedAt = GLib.get_monotonic_time() / 1000),
      this,
    );
  }

  /** The focused window has text selected, as far as the primary selection tells. */
  likely() {
    if (this._said() === false) return false;
    return this._owned && this._changedAt >= this._focusedAt;
  }

  /** The selected text, or "" when there's none. */
  read() {
    if (!this.likely()) return Promise.resolve("");
    return new Promise((resolve) =>
      St.Clipboard.get_default().get_text(St.ClipboardType.PRIMARY, (_clipboard, text) => resolve(text ?? "")),
    );
  }

  destroy() {
    global.display.get_selection().disconnectObject(this);
    global.display.disconnectObject(this);
  }
}
