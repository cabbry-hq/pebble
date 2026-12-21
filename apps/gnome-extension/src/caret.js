// Where the caret and the word before it are on screen, as the app's
// accessibility tree (AT-SPI) says, the way GNOME's Magnifier follows the
// caret (ui/magnifier.js). Apps also tell the input method where their caret
// is, but GTK tells it only now and then: typing, it still points at the
// start of the line. The app answers in its window's pixels; this adds the
// window's place on the stage.

import Atspi from "gi://Atspi";
import Meta from "gi://Meta";
import { FocusedBoxes } from "./focused.js";

const TOPLEVEL = new Set([Atspi.Role.FRAME, Atspi.Role.DIALOG, Atspi.Role.WINDOW]);
/** A caret moved by keys or a click, and one moved by typing, which GTK tells only as a change. */
const EVENTS = ["object:text-caret-moved", "object:text-changed"];
/** What takes an app's keyboard, so only that box's changes count. */
const FOCUS = "object:state-changed:focused";
/** A block (a paragraph, a list item) in a rich editor, in its parent's text. */
const OBJECT = "\uFFFC";
/** How far down a rich editor's blocks go, and up from one to the editor (`doc.rs`). */
const DEPTH = 4;
/** How far up from a box its app is looked for. */
const MOST_PARENTS = 64;

export class Caret {
  /** @param {() => void} onMoved Called when an app's caret moves or its text changes. */
  constructor(onMoved) {
    /** The text whose caret moved last, and its window. */
    this._source = null;
    this._toplevel = null;
    /** Whether the text is a web page's in Chromium, which answers in device pixels (`_scale`). */
    this._web = false;
    /** That page's document: Chromium counts a character's place from its corner (`_pageCorner`). */
    this._page = null;
    if (Atspi.init() === 0) Atspi.set_timeout(250, 250);
    this._boxes = new FocusedBoxes();
    const moved = (source) => {
      if (source !== this._source) {
        this._source = source;
        this._toplevel = null;
        this._web = false;
        this._page = null;
      }
      onMoved();
    };
    this._focus = Atspi.EventListener.new((event) => {
      if (event.detail1 !== 1) return;
      try {
        const pid = event.source.get_process_id();
        this._boxes.focused(pid, event.source.path);
        // Chromium tells of the caret before the focus, so the box's first
        // caret was turned away as not yet focused: this is its first word.
        if (pid === focusedPid()) moved(event.source);
      } catch {
        // The app went meanwhile.
      }
    });
    this._listener = Atspi.EventListener.new((event) => {
      try {
        // Only the app being written in: a terminal elsewhere changes its text all the time.
        const pid = event.source.get_process_id();
        if (pid !== focusedPid()) return;
        // And only its box with the keyboard: a log or a reply streaming in beside it isn't read.
        const box = this._boxIn(pid, event);
        if (box) moved(box);
      } catch {
        // The app went meanwhile.
      }
    });
    try {
      this._focus.register(FOCUS);
      for (const event of EVENTS) this._listener.register(event);
    } catch (e) {
      // No accessibility bus: the input method's word on the caret is all there is.
      console.warn(`Pebble: no accessibility events: ${e}`);
    }
  }

  /**
   * The caret, and the start of the word `word` characters before it, in the
   * stage's pixels, if the app in `window` says; null when it doesn't.
   */
  read(window, word) {
    try {
      const source = this._focused(window);
      const found = source && caretIn(source);
      if (!found) return null;
      const { text, offset } = found;
      const caret = extents(text, offset);
      if (!caret) return null;
      const start = word > 0 ? (extents(text, offset - word) ?? caret) : caret;
      const area = contentRect(window);
      const scale = this._scale(window, area);
      const origin = this._origin(window, area);
      const page = this._surface(window) ? this._pageCorner() : { x: 0, y: 0 };
      const place = (r) => ({
        x: origin.x + scale * (page.x + r.x),
        y: origin.y + scale * (page.y + r.y),
        height: scale * r.height,
      });
      // The app asks the box itself where the caret is in all of its text (`marks.rs`).
      return { caret: place(caret), word: place(start), access: { pid: window.get_pid(), path: source.path } };
    } catch {
      // The app went, or doesn't answer: the input method's caret stands.
      return null;
    }
  }

  /**
   * Whether the box with the keyboard in `window` has text selected, as its
   * accessibility tree says: the block the caret is in, or the box around it
   * (a selection that ends where a block starts). Null when the app doesn't say.
   */
  selects(window) {
    try {
      const source = this._focused(window);
      const found = source && caretIn(source);
      if (!found) return null;
      const box = source.get_text_iface();
      // Through Text's own method, as `caretIn` reads it.
      const count = (text) => (text ? Atspi.Text.prototype.get_n_selections.call(text) : 0);
      return count(found.text) > 0 || count(box) > 0;
    } catch {
      return null;
    }
  }

  /**
   * Move the caret (or a selection's end) of the page's box with the keyboard
   * in `window` one character, and return what puts it back; null where
   * there's no such box, or nothing to move in it. Chromium tells the input
   * method what's around its caret only when the caret or text changes, so a
   * window it takes the keyboard back in says nothing until then (`_ask`).
   * A selection put back runs forward, whichever way it was made.
   */
  nudge(window) {
    try {
      const source = this._focused(window);
      const found = source && this._web && caretIn(source);
      if (!found) return null;
      const { text } = found;
      const T = Atspi.Text.prototype;
      if (T.get_n_selections.call(text) > 0) {
        const { start_offset: start, end_offset: end } = T.get_selection.call(text, 0);
        T.set_selection.call(text, 0, start, end - 1);
        return () => T.set_selection.call(text, 0, start, end);
      }
      const offset = T.get_caret_offset.call(text);
      const other = offset > 0 ? offset - 1 : offset + 1;
      if (other > T.get_character_count.call(text)) return null;
      T.set_caret_offset.call(text, other);
      return () => T.set_caret_offset.call(text, offset);
    } catch {
      return null;
    }
  }

  /**
   * The box with the keyboard in `window`, for the app to ask itself (Marks):
   * its accessibility path and the process that answers for it, and how its
   * window sits on the stage. Null when the app doesn't say.
   */
  box(window) {
    try {
      const source = this._focused(window);
      if (!source) return null;
      const area = contentRect(window);
      const origin = this._origin(window, area);
      return {
        pid: window.get_pid(),
        path: source.path,
        area,
        origin,
        page: this._surface(window),
        scale: this._scale(window, area),
      };
    } catch {
      return null;
    }
  }

  /**
   * The box with app `pid`'s keyboard an event is in, or null when it's
   * elsewhere. A rich editor's caret moves in its blocks (`doc.rs`), so a
   * caret move steps up to the editor; other text has to be the box itself.
   */
  _boxIn(pid, event) {
    const focus = this._boxes.of(pid);
    if (focus === undefined || event.source.path === focus) return event.source;
    if (event.type !== EVENTS[0]) return null;
    let at = event.source.get_parent();
    for (let up = 1; at && up < DEPTH; up++, at = at.get_parent()) {
      if (at.path === focus) return at;
    }
    return null;
  }

  /** The text that last moved its caret or changed, if it has the keyboard in `window`. */
  _focused(window) {
    const source = this._source;
    if (!source) return null;
    const pid = source.get_process_id();
    // The app threw the box away (a disposed object answers nothing): it's forgotten until the next
    // event, or it would stand between every read and the input method's caret.
    if (typeof pid !== "number") return this._forget();
    if (pid !== window.get_pid()) return null;
    if (!source.get_state_set().contains(Atspi.StateType.FOCUSED)) return null;
    if (!this._toplevel) ({ window: this._toplevel, web: this._web, page: this._page } = toplevel(source));
    const states = this._toplevel?.get_state_set();
    if (this._toplevel && !states) return this._forget();
    // A box can say it has the keyboard while its window doesn't.
    if (!states?.contains(Atspi.StateType.ACTIVE)) return null;
    return source;
  }

  /** Forget the text that last moved its caret; null, for `_focused` to answer. */
  _forget() {
    this._source = null;
    this._toplevel = null;
    this._web = false;
    this._page = null;
    return null;
  }

  /**
   * Stage pixels to one of the app's. One where the monitor isn't scaled;
   * scaled, it depends on whether Mutter lays monitors out in logical pixels,
   * which GNOME Shell doesn't say, so the window's two sizes tell. Chromium
   * (Chrome, every Electron app) gives its window's size in its own pixels
   * but a page's text in the screen's device pixels, so a page's text takes
   * the monitor's scale off too: on Wayland, where that was measured; under
   * XWayland it answers as it did.
   */
  _scale(window, area) {
    const monitor = global.display.get_monitor_scale(window.get_monitor());
    if (monitor === 1) return 1;
    const size = this._toplevel?.get_size();
    const own = size && size.x > 0 ? Math.round((area.width / size.x) * 4) / 4 || 1 : 1;
    const wayland = window.get_client_type() === Meta.WindowClientType.WAYLAND;
    return this._web && wayland ? own / monitor : own;
  }

  /**
   * Whether the text is a page in Chromium on Wayland, which counts from its
   * window's whole surface, shadow and all, rather than the window's corner;
   * and a character's place from the page's corner, below its title bar and
   * any infobar, in device pixels. Measured on GNOME 50 at 1 and 1.25, framed,
   * maximized and full screen; frameless, the three corners are the same.
   */
  _surface(window) {
    return this._web && window.get_client_type() === Meta.WindowClientType.WAYLAND;
  }

  /** Where the app's own pixels count from on the stage (`_surface`). */
  _origin(window, area) {
    if (!this._surface(window)) return { x: area.x, y: area.y };
    const buffer = window.get_buffer_rect();
    return { x: buffer.x, y: buffer.y };
  }

  /** The page's corner in its window, in the app's pixels; none when it doesn't say. */
  _pageCorner() {
    const corner = this._page?.get_extents(Atspi.CoordType.WINDOW);
    return corner ? { x: corner.x, y: corner.y } : { x: 0, y: 0 };
  }

  destroy() {
    try {
      this._focus?.deregister(FOCUS);
      for (const event of EVENTS) this._listener?.deregister(event);
    } catch {
      // No accessibility bus: nothing was listening.
    }
    this._focus = null;
    this._listener = null;
    this._source = null;
    this._toplevel = null;
    this._page = null;
  }
}

/** Where a window's own pixels start on the stage (GNOME 46 has no `get_client_content_rect`). */
function contentRect(window) {
  return window.get_client_content_rect?.() ?? window.frame_rect_to_client_rect(window.get_frame_rect());
}

/** The process of the window with the keyboard, if any. */
function focusedPid() {
  return global.display.focus_window?.get_pid() ?? null;
}

/**
 * The text the caret is in, and where in it. A rich editor (Lexical,
 * ProseMirror) holds one character per block, U+FFFC, and the caret sits in
 * the block, so this steps down to it (`doc.rs` reads the same way).
 */
function caretIn(source) {
  let text = source.get_text_iface();
  if (!text) return null;
  let offset = text.get_caret_offset();
  for (let depth = 0; depth < DEPTH && offset >= 0; depth++) {
    // Through Text's own method: the box is its own Text, and `text.get_text`
    // finds Accessible's, which takes nothing and answers the Text itself.
    if (Atspi.Text.prototype.get_text.call(text, offset, offset + 1) !== OBJECT) break;
    const hyper = source.get_hypertext_iface();
    const link = hyper?.get_link(hyper.get_link_index(offset));
    const block = link?.get_object(0);
    const inner = block?.get_text_iface();
    if (!inner) break;
    source = block;
    text = inner;
    offset = inner.get_caret_offset();
  }
  return { text, offset };
}

/**
 * The window an accessible is in, and the web page Chromium shows it in, if
 * it is in one, whose text answers in device pixels (`_scale`). The window is the
 * outermost one under the app: a page's own dialog (`role="dialog"`) is in
 * the page, which is in the window.
 */
function toplevel(accessible) {
  let page = null;
  let window = null;
  let at = accessible;
  for (let up = 0; at && up < MOST_PARENTS; up++, at = at.get_parent()) {
    const role = at.get_role();
    if (role === Atspi.Role.APPLICATION) break;
    if (TOPLEVEL.has(role)) window = at;
    else if (role === Atspi.Role.DOCUMENT_WEB) page ??= at;
  }
  if (roleOf(at) !== Atspi.Role.APPLICATION || !page || toolkit(at) !== "Chromium")
    return { window, web: false, page: null };
  return { window, web: true, page };
}

function roleOf(accessible) {
  return accessible?.get_role() ?? null;
}

/** The app's toolkit ("Chromium", "GTK"); none when it doesn't say. */
function toolkit(app) {
  try {
    return app.get_toolkit_name();
  } catch {
    return null;
  }
}

/** Where the character at `offset` starts; past the last one, where the one before it ends. */
function extents(text, offset) {
  const here = text.get_character_extents(offset, Atspi.CoordType.WINDOW);
  if (here.width > 0 || here.height > 0) return { x: here.x, y: here.y, height: here.height };
  if (offset === 0) return null;
  const before = text.get_character_extents(offset - 1, Atspi.CoordType.WINDOW);
  if (before.width === 0 && before.height === 0) return null;
  return { x: before.x + before.width, y: before.y, height: before.height };
}
