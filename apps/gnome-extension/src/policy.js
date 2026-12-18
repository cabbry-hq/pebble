// Which keys the Island keeps, and the Charge, decided inside GNOME Shell the
// moment a key arrives: the same rules as apps/desktop/src-tauri/src/keys.rs
// and compose.rs, which Windows and macOS run in the app itself. Keep the two
// in step; test/policy.test.js holds this side to the Rust tests' cases.
//
// Nothing here touches GNOME: input.js turns a key event into the plain
// `Key` below, and this answers whether the app or the Island gets it.

export const NONE = 0;
export const OFFERING = 1;
export const PICKING = 2;
export const REWRITES = 3;
/** Only Esc, to stop a Charge or the Rewrites being written. */
export const ESCAPE = 4;
/** Candidates show with the first one selected: as `OFFERING`, and Enter takes it. */
export const SELECTED = 5;
/** A Composer is opening: every key is kept for it. */
export const COMPOSING = 6;

/** The levels as the app names them (`KeyLevel` in native.rs). */
export const LEVELS = {
  none: NONE,
  offering: OFFERING,
  picking: PICKING,
  rewrites: REWRITES,
  escape: ESCAPE,
  selected: SELECTED,
};

/** However slow the Composer is to open, keys go back to the app after this. */
export const COMPOSE_AT_MOST_MS = 3000;

/**
 * A key as GNOME read it.
 * @typedef {object} Key
 * @property {number} code The hardware key (an XKB keycode), which pairs a release with its press.
 * @property {boolean} down Pressed, or released.
 * @property {string} name "tab", "esc", "enter", "backspace", "space", "left", "right", "up", "down",
 *   "digit" or "other".
 * @property {number} [digit] The digit it types, for "digit".
 * @property {string} text What it types, if anything.
 * @property {boolean} shift
 * @property {boolean} chord Control, Alt, Super or Meta held: a shortcut, which is the app's.
 * @property {boolean} alone No modifier at all was held as it went down (for the Charge key).
 * @property {boolean} chargeHeld The Charge key's modifier is held, as the keyboard says.
 * @property {boolean} repeat An auto-repeat of a key held down, not a fresh press.
 */

/**
 * The Island key `key` is at `level`, if the Island wants it (`island_key` in keys.rs).
 * @param {Key} key
 * @param {number} level
 * @param {number} count How many Candidates the digits pick from.
 * @returns {object | null} The key as the Island hears it (`IslandKey`), or null for the app.
 */
export function islandKey(key, level, count) {
  if (level === NONE || key.chord) return null;
  if (level === ESCAPE) return key.name === "esc" ? { key: "esc" } : null;
  if (level === REWRITES) {
    if (key.name === "up" || key.name === "down") return { key: key.name };
    if (key.name === "left" || key.name === "right") return null;
  }
  const picking = level === PICKING || level === REWRITES;
  switch (key.name) {
    case "digit":
      if (picking && !key.shift) return key.digit <= count ? { key: "digit", digit: key.digit } : null;
      break;
    case "tab":
      return { key: "tab", shift: key.shift };
    case "esc":
      return { key: "esc" };
    case "enter":
      if ((picking || level === SELECTED) && !key.shift) return { key: "enter" };
      break;
    case "space":
      if (level === PICKING && !key.shift) return { key: "space" };
      break;
    case "left":
    case "right":
      if (picking) return { key: key.name };
      break;
  }
  return level === REWRITES && key.text ? { key: "text", text: key.text } : null;
}

/** The level once the Island has `kept` at `level`, since the next key may come before it answers (`keep`). */
export function levelAfter(kept, level) {
  const moves = ["tab", "up", "down"].includes(kept.key);
  if (moves && level === REWRITES) return REWRITES;
  if (kept.key === "tab" || kept.key === "left" || kept.key === "right") return PICKING;
  if (kept.key === "esc" && level === PICKING) return OFFERING;
  return NONE;
}

/** The Charge key's hold: up, down alone, or down but called off. */
const IDLE = 0;
const ALONE = 1;
const SPOILED = 2;

/**
 * The key level, the Composer opening and the Charge, for the focused box.
 * `onKept` and `onCharge` tell the app; the rest is answered at once.
 */
export class Keys {
  /**
   * @param {{ onKept(key: object): void, onCharge(event: string): void, now?: () => number }} out
   */
  constructor(out) {
    this._out = out;
    this._now = out.now ?? (() => Date.now());
    this.level = NONE;
    /** The level the app last set for this box, which a read finding it unchanged restores. */
    this._raised = NONE;
    this._count = 0;
    /** The Composer's text so far and when keeping began; null while none is opening. */
    this._compose = null;
    /** The hardware keys whose press Pebble kept: their release is kept too. */
    this._kept = new Set();
    /** XKB keycodes of the Charge key the writer chose; empty: no Charge. */
    this._chargeCodes = [];
    this._chargeable = false;
    this._hold = IDLE;
  }

  /**
   * The app's level for the box it heard about last (`raise`); lowering always holds. While a Composer
   * opens, none does: what the Island showed before it comes late, and the keys are the Composer's.
   */
  raise(level, count) {
    if (this.composing()) return;
    this._count = count;
    this._raised = level;
    this.level = level;
  }

  /** A box Pebble hasn't shown the app yet: keys go to the app until it answers for it. */
  newField() {
    if (this.composing()) return;
    this.level = NONE;
    this._raised = NONE;
  }

  /** A read found the box as it was: what the Island shows still holds, and so do its keys. */
  sameField() {
    this.level = this._raised;
  }

  /** Which keys Charge (XKB keycodes; none turns Charging off), and whether the focused box is one a Charge works in. */
  setCharge(codes, chargeable) {
    this._chargeCodes = codes;
    this._chargeable = chargeable;
  }

  setChargeable(yes) {
    this._chargeable = yes;
  }

  /** A Composer is opening: keys are kept from now on (once begun, it goes on; one that never opened is over). */
  startCompose() {
    if (!this.composing()) this._compose = { text: "", since: this._now() };
    this._setLevel(COMPOSING);
  }

  composing() {
    return this._compose !== null && this._now() - this._compose.since < COMPOSE_AT_MOST_MS;
  }

  /** Keeping for the Composer ends: the text kept, for it (it has the keyboard now) or for the app. */
  finishCompose() {
    const text = this._compose?.text ?? "";
    this._compose = null;
    if (this.level === COMPOSING) this._setLevel(NONE);
    return text;
  }

  _setLevel(n) {
    this._raised = n;
    this.level = n;
  }

  /** Focus left the box, a click may have, or its release went unseen: a Charge held now isn't one. */
  spoilCharge() {
    if (this._hold === ALONE) this._out.onCharge("cancel");
    if (this._hold !== IDLE) this._hold = SPOILED;
  }

  /**
   * A key on its way to the focused box: true keeps it from the app.
   * @param {Key} key
   */
  decide(key) {
    // A release the keyboard says happened while Pebble wasn't told (focus moved mid-hold).
    // The app still thinks the key is down, so it hears the Charge called off.
    if (this._hold !== IDLE && !key.chargeHeld && !this._chargeCodes.includes(key.code)) {
      this.spoilCharge();
      this._hold = IDLE;
    }
    if (!key.down) return this._release(key);
    if (this._chargeCodes.includes(key.code)) {
      // Held, the key repeats: the Charge started with the first press. It always reaches the app.
      if (this._hold === IDLE) {
        const alone = key.alone && this._chargeable;
        this._hold = alone ? ALONE : SPOILED;
        if (alone) this._out.onCharge("down");
      }
      return false;
    }
    this.spoilCharge();
    // Auto-repeat of a key the Island took: the whole press is the Island's, up to its release
    // (as win/hook.rs and mac/tap.rs). Differs from the desktop app on Windows, macOS and KDE: their
    // hooks take every press of a kept key as its repeat, so one whose release went unseen keeps the
    // key until the next release; Clutter marks repeats (FLAG_REPEATED), so here a fresh press is decided afresh.
    if (this.finishKept(key)) return true;
    const kept = this._press(key);
    if (kept) this._kept.add(key.code);
    else if (!isModifier(key) && this.level !== COMPOSING) this.level = NONE;
    return kept;
  }

  _release(key) {
    if (this._chargeCodes.includes(key.code)) {
      const was = this._hold;
      this._hold = IDLE;
      if (was === ALONE) this._out.onCharge("up");
      return false;
    }
    return this.finishKept(key);
  }

  /**
   * A repeat or release of a key the Island took: true, keeping it from the app, while its press was kept.
   * A fresh press of a kept key means its release went unseen: it's forgotten, and the press is for
   * the caller to decide (`decide`), or the app's, release and all, where there's no box.
   */
  finishKept(key) {
    if (!key.down) return this._kept.delete(key.code);
    if (!this._kept.has(key.code)) return false;
    if (key.repeat) return true;
    this._kept.delete(key.code);
    return false;
  }

  _press(key) {
    if (this.level === COMPOSING) return this._composeKey(key);
    const kept = islandKey(key, this.level, this._count);
    if (!kept) return false;
    // Typing over Rewrites opens the Composer: the keys that follow are kept for it.
    if (kept.key === "text" && this.level === REWRITES) this.startCompose();
    else this._setLevel(levelAfter(kept, this.level));
    this._out.onKept(kept);
    return true;
  }

  /** A key while the Composer opens (`compose::key`): its text is gathered, shortcuts still reach the app. */
  _composeKey(key) {
    if (key.chord || !this._compose) return false;
    if (!this.composing()) {
      console.warn(
        `Pebble: the Composer never opened; its ${[...this._compose.text].length} kept characters are dropped`,
      );
      this._compose = null;
      this._setLevel(NONE);
      return false;
    }
    if (key.name === "backspace") this._compose.text = [...this._compose.text].slice(0, -1).join("");
    else if (!["tab", "esc", "enter", "left", "right", "up", "down"].includes(key.name)) this._compose.text += key.text;
    return true;
  }
}

/** Shift, Control, Alt, Super and the like change nothing in the box by themselves. */
export function isModifier(key) {
  return key.name === "modifier";
}
