// The box with the keyboard in each app, as its focus events say. An app's
// other text (a chat log, a reply streaming in) changes all the time; only
// the box being written in is worth a read, and each read holds up GNOME
// Shell while the app answers.

/** How many apps are remembered; the one heard from longest ago goes first. */
const MOST = 64;

export class FocusedBoxes {
  constructor() {
    /** @type {Map<number, string>} Each app's process, and the accessibility path of what has its keyboard, oldest first. */
    this._by = new Map();
  }

  /** Something in app `pid` took the keyboard: a box, a button, a list. */
  focused(pid, path) {
    this._by.delete(pid);
    if (this._by.size >= MOST) this._by.delete(this._by.keys().next().value);
    this._by.set(pid, path);
  }

  /** The path of what has app `pid`'s keyboard; undefined when its focus hasn't been seen move. */
  of(pid) {
    return this._by.get(pid);
  }

  /**
   * Whether a change at `path` in app `pid` is the box with the keyboard. An
   * app whose focus Pebble hasn't seen move (it had it before Pebble began)
   * is taken at its word, and the box's own state decides later.
   */
  allows(pid, path) {
    const focus = this._by.get(pid);
    return focus === undefined || focus === path;
  }
}
