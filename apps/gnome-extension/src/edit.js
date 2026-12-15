// Writing into the focused box through the input method, as a keyboard for
// another language would: delete the text around the caret, then commit the
// new text; with text selected, commit alone, which the app writes over the
// selection. Each write first checks the box still reads what Pebble expects.
//
// The text around the caret can be out of date: GTK doesn't say when Home,
// End or Ctrl+A move the caret or select (`stale`). Then nothing is deleted
// by position, which could hit the wrong characters.

import { points, utf16 } from "./text.js";

const CHANGED = "The text changed. Try again.";
const NO_BOX = "Pebble can't see a text box here.";
const LOST =
  "Pebble lost track of the cursor here. Type a letter or move the cursor with an arrow key, then try again.";
/** GNOME passes at most about 4000 bytes of text around the caret; a box near that may be cut. */
const CUT_BYTES = 3800;

const encoder = new TextEncoder();

/** The box's text around the caret, its caret and selection end (UTF-16 offsets), or null. */
function around(im) {
  const [text, cursor, anchor] = im.getSurroundingText();
  if (text === null || text === undefined || im.hasPreedit()) return null;
  return { text, cursor: utf16(text, cursor), anchor: utf16(text, anchor) };
}

/** Delete `from`..`to` (UTF-16 offsets in `box.text`) and put `insert` there. */
function write(im, box, from, to, insert) {
  const at = points(box.text, box.cursor);
  const start = points(box.text, from);
  const end = points(box.text, to);
  if (end > start) im.delete_surrounding(start - at, end - start);
  im.commit(insert);
}

const same = (a, b) => a.text === b.text && a.cursor === b.cursor && a.anchor === b.anchor;

/**
 * Replace `before` UTF-16 units before the caret and `after` after it, which
 * must read `expect`, with `text` (a Candidate or a Snippet).
 */
export function replace(im, edit, stale) {
  const box = around(im);
  if (!box) return NO_BOX;
  if (stale) return CHANGED;
  const from = box.cursor - edit.before;
  const to = box.cursor + edit.after;
  if (from < 0 || to > box.text.length || box.text.slice(from, to) !== edit.expect) return CHANGED;
  write(im, box, from, to, edit.text);
  return "";
}

/** What a Rewrite replaces, captured; `apply` writes over it while the box still reads the same. */
export class Rewrites {
  /** @param {import("./selection.js").Selection} selection */
  constructor(selection) {
    this._selection = selection;
    this._captured = null;
    this._captures = 0;
  }

  /**
   * The selection, or else the whole box, up to `limit` UTF-16 units and one more (`capture_target`).
   * @returns {Promise<object>} The target as the app hears it (`TargetInfo`), or `{ error }`.
   */
  async capture(im, limit, stale) {
    const box = around(im);
    if (!box) return { error: NO_BOX };
    let target;
    if (box.cursor !== box.anchor && !stale) {
      const from = Math.min(box.cursor, box.anchor);
      const to = Math.max(box.cursor, box.anchor);
      target = { kind: "said", box, text: box.text.slice(from, to), whole: false };
    } else {
      // A selection the app didn't say it made.
      const selected = await this._selection.read();
      if (selected) target = { kind: "selected", text: selected, whole: false };
      else if (stale) return { error: LOST };
      else target = { kind: "box", box, text: box.text, whole: true };
    }
    if (target.whole && encoder.encode(box.text).length >= CUT_BYTES) {
      return { error: "This text is too long to rewrite whole here. Select the part to rewrite." };
    }
    this._captures += 1;
    this._captured = { id: this._captures, ...target };
    return {
      id: this._captures,
      text: target.text.slice(0, limit + 1),
      whole: target.whole,
      beforeCaret: Array.from(box.text.slice(0, box.cursor)).at(-1) ?? "",
    };
  }

  /** Write `text` over the target captured as `id`, or (`insert`) at the caret. */
  async apply(im, id, text, insert, stale) {
    const captured = this._captured;
    if (!captured || captured.id !== id) return "Charge again: the text to rewrite is gone.";
    const box = around(im);
    if (!box) return NO_BOX;
    if (insert) {
      // At the caret: whatever is selected stays, and the Rewrite goes after it.
      if (box.cursor !== box.anchor || (await this._selection.read())) return "changed";
      im.commit(text);
    } else if (captured.kind === "selected") {
      if ((await this._selection.read()) !== captured.text) return "changed";
      im.commit(text);
    } else {
      if (stale || !same(box, captured.box)) return "changed";
      if (captured.kind === "said") im.commit(text);
      else write(im, box, 0, box.text.length, text);
    }
    this._captured = null;
    return "";
  }
}

/** Type `text` at the caret (the Composer's text, when it never opened). */
export function type(im, text) {
  if (!around(im)) return NO_BOX;
  if (text) im.commit(text);
  return "";
}
