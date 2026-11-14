import type { CaretRect } from "@/lib/field/caret";
import { dismissedKey as keyOf, shiftDismissed } from "@/lib/marks/dismissed";
import { MarksLayer, type PlacedMark } from "@/lib/marks/layer";
import { subtract } from "@/lib/marks/region";
import type { Mark } from "@/lib/marks/types";
import { request } from "@/lib/messages";
import * as settings from "@/lib/storage";
import { boxText, markBoxes, markCovers, type FieldEvent, type NativeField, type NativeRect } from "~/native";
import type { IslandStore } from "./store";

/** Typing pauses this long before the box is checked. */
const CHECK_AFTER_MS = 450;
/** After the caret or the box moved, this long before the Marks are placed again. */
const PLACE_AFTER_MS = 40;
/** After a scroll or a drag, the Marks come back this long after the last of it, if no read brought them sooner. */
const SETTLE_MS = 250;
/** A Mark on the word just typed waits this long after the last key before it shows. */
const HOLD_MS = 2000;
/** Text past this is checked only around the caret. */
const MAX_CHECK = 20_000;
/** While Marks show, how often to ask which windows are in front of the box. */
const COVERS_EVERY_MS = 250;
/** How far past the box a Mark may draw (an underline below the last line). */
const SPILL = 8;
/** When the box can't be measured (its window mid-animation, a Space switching), how soon to try again, and how often. */
const LOST_RETRY_MS = 250;
const LOST_TRIES = 20;
/** How many boxes' dismissed Marks are remembered. */
const REMEMBERED_BOXES = 50;

/** The Mark the caret is in, its text either side of the caret, and where its first line is. */
export interface MarkAtCaret {
  mark: Mark;
  before: string;
  after: string;
  anchor: CaretRect;
}

/** The box the Marks are for: the app and window it's in. */
interface Box {
  app: string;
  title: string;
}

const sameBox = (box: Box | null, f: NativeField) => !!box && box.app === f.app && box.title === f.title;
const boxKey = (f: NativeField) => `${f.app}\n${f.title}`;

/** A Mark found again by the next check: kept as it was, so it doesn't play its entrance again. */
const sameMark = (m: Mark) => `${m.kind}:${m.start}:${m.end}:${m.text}`;

/**
 * Marks in the box being written in, in another app: its text is checked
 * after a pause in typing, and Rust says where each Mark's words are on
 * screen. The shared `MarksLayer` draws them in the Island's window, over a
 * stand-in for the box that clips them to the part on screen. A Mark's
 * offsets here count from the start of the box, not of the text checked.
 */
export function createMarks(store: IslandStore, changed: () => void) {
  const host = document.createElement("div");
  const layer = new MarksLayer(host.attachShadow({ mode: "open" }));
  /** Where the box is in this window: the layer clips the Marks to it. */
  const stand = document.createElement("div");
  Object.assign(stand.style, { position: "fixed", visibility: "hidden", pointerEvents: "none", margin: "0" });
  document.body.prepend(host, stand);

  let box: Box | null = null;
  let last: NativeField | null = null;
  let marks: Mark[] = [];
  let placed: PlacedMark[] = [];
  let frame: NativeRect | null = null;
  /** The parts of the box other windows cover, or null when its window left the screen. */
  let covers: NativeRect[] | null = [];
  let coversTimer: ReturnType<typeof setInterval> | undefined;
  let asking = false;
  let visible = false;
  let active: Mark | null = null;
  let typedAt = 0;
  /** The rules changed: the next check's Marks replace the ones on show, even where they match. */
  let fresh = false;
  /** The Marks the writer dismissed, per box: they stay away when the writer comes back to it from another app. */
  const ignoredIn = new Map<string, Set<string>>();
  let ignored = new Set<string>();
  /** Tries left at placing Marks the box couldn't be measured for. */
  let lostTries = 0;
  // Each check and each placing has a number: an answer for an older one is dropped.
  let checks = 0;
  let placings = 0;
  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  let placeTimer: ReturnType<typeof setTimeout> | undefined;

  const on = (f: NativeField | null): f is NativeField => {
    const { prefs } = store.get();
    return !!f && prefs.marks && !prefs.offIn.includes(f.app);
  };

  function show() {
    layer.setStyle(store.get().prefs.markStyle);
    if (frame) {
      Object.assign(stand.style, {
        left: `${frame.left}px`,
        top: `${frame.top}px`,
        width: `${frame.width}px`,
        height: `${frame.height}px`,
      });
    }
    layer.show(stand, placed);
    layer.setActive(active);
    layer.setHidden(false);
    cut();
    const now = placed.length > 0;
    if (now) watchCovers();
    else stopCovers();
    if (now !== visible) {
      visible = now;
      changed();
    }
  }

  /** Draw only where no other window is in front of the box. */
  function cut() {
    if (!frame || !covers) return layer.setRegion(covers ? null : []);
    const { left, top, width, height } = frame;
    // A tint stays inside its line, so it stops at the box: a line cut off at the bottom doesn't spill onto a status bar.
    const spill = store.get().prefs.markStyle === "tint" ? 0 : SPILL;
    const room = { left: left - spill, top: top - spill, width: width + 2 * spill, height: height + 2 * spill };
    layer.setRegion(covers.length ? subtract(room, covers) : null);
  }

  // Windows move, open and come forward without a key or a click in the box: ask now and then.
  function watchCovers() {
    coversTimer ??= setInterval(() => void askCovers(), COVERS_EVERY_MS);
  }

  function stopCovers() {
    clearInterval(coversTimer);
    coversTimer = undefined;
  }

  async function askCovers() {
    if (asking) return;
    asking = true;
    const mine = placings;
    const got = await markCovers().catch(() => covers);
    asking = false;
    // A placing since brought its own.
    if (mine !== placings || !placed.length) return;
    if (JSON.stringify(got) === JSON.stringify(covers)) return;
    covers = got;
    cut();
  }

  function clear() {
    clearTimeout(checkTimer);
    clearTimeout(placeTimer);
    checks++;
    placings++;
    marks = [];
    placed = [];
    active = null;
    stopCovers();
    layer.clear();
    if (visible) {
      visible = false;
      changed();
    }
  }

  function scheduleCheck(ms: number) {
    clearTimeout(checkTimer);
    // A check on its way read the text before this change: its offsets would be off.
    checks++;
    checkTimer = setTimeout(() => void check(), ms);
  }

  function schedulePlace(ms: number) {
    clearTimeout(placeTimer);
    placeTimer = setTimeout(() => void place(), ms);
  }

  async function check() {
    const mine = ++checks;
    if (!box) return;
    const got = await boxText(MAX_CHECK).catch(() => null);
    if (mine !== checks) return;
    if (!got || got.app !== box.app) return clear();
    const result = await request("marks:check", { text: got.text, lang: undefined }).catch(() => null);
    if (mine !== checks || !result) return;
    const caret = last?.offset ?? -1;
    const sinceTyped = Date.now() - typedAt;
    let held = false;
    const shown = new Map(fresh ? [] : marks.map((m) => [sameMark(m), m]));
    fresh = false;
    marks = result.marks
      .map((m) => ({ ...m, start: m.start + got.offset, end: m.end + got.offset }))
      .map((m) => shown.get(sameMark(m)) ?? m)
      .filter((m) => !ignored.has(keyOf(m)))
      .filter((m) => {
        // The word being typed has Candidates of its own; its Mark waits until the writer stops.
        const typing = sinceTyped < HOLD_MS && m.start <= caret && caret <= m.end;
        held ||= typing;
        return !typing;
      });
    if (held) checkTimer = setTimeout(() => void check(), HOLD_MS - sinceTyped + 50);
    await place();
  }

  async function place() {
    const mine = ++placings;
    const list = marks;
    if (!list.length) {
      placed = [];
      return show();
    }
    const spans = list.map(({ start, end, text }) => ({ start, end, text }));
    const got = await markBoxes(spans).catch(() => null);
    if (mine !== placings || list !== marks) return;
    if (!got) return lost();
    lostTries = 0;
    frame = got.frame;
    covers = got.covers;
    const { left, top } = got.frame;
    placed = list.flatMap((mark, i) => {
      const rects = got.boxes[i];
      if (!rects?.length) return [];
      return [
        {
          mark,
          boxes: rects.map((r) => ({ left: r.left - left, top: r.top - top, width: r.width, height: r.height })),
        },
      ];
    });
    show();
  }

  /**
   * The box couldn't be measured: its window is moving between Spaces, leaving full screen or
   * coming forward. The Marks hide but are kept, and placed again once it can be; dropping them
   * would leave the box bare until the next edit.
   */
  function lost() {
    placed = [];
    show();
    if (lostTries >= LOST_TRIES) return;
    lostTries++;
    schedulePlace(LOST_RETRY_MS);
  }

  /** The dismissed Marks of the box `f` is in, the box remembered last. */
  function ignoredFor(f: NativeField): Set<string> {
    const key = boxKey(f);
    const set = ignoredIn.get(key) ?? new Set<string>();
    ignoredIn.delete(key);
    ignoredIn.set(key, set);
    if (ignoredIn.size > REMEMBERED_BOXES) ignoredIn.delete(ignoredIn.keys().next().value ?? "");
    return set;
  }

  /** The field Rust read after a key, a click or a scroll. */
  function onField(event: FieldEvent) {
    const before = last;
    const f = event.field;
    last = f;
    if (!on(f)) {
      box = null;
      return clear();
    }
    if (!sameBox(box, f)) {
      clear();
      lostTries = 0;
      ignored = ignoredFor(f);
      box = { app: f.app, title: f.title };
      return scheduleCheck(CHECK_AFTER_MS);
    }
    const edited =
      !before ||
      f.length !== before.length ||
      (f.offset === before.offset && (f.before !== before.before || f.after !== before.after));
    if (edited) {
      typedAt = Date.now();
      shiftForEdit(before, f);
      return scheduleCheck(CHECK_AFTER_MS);
    }
    // The caret moved, or the box did: the Marks follow the text on screen.
    if (marks.length) schedulePlace(PLACE_AFTER_MS);
  }

  /**
   * An edit between two reads: Marks before it stay where they are, Marks after it move by its
   * length and are placed again at once (Rust checks each still holds its words), and Marks it
   * touched go until the check finds them again. Mutates in place, so a shown Mark keeps its element.
   */
  function shiftForEdit(before: NativeField | null, f: NativeField) {
    const was = before?.offset ?? 0;
    const now = f.offset ?? 0;
    // A box that doesn't say its length can't say how far the text after the edit moved.
    const known = before && f.length !== null && before.length !== null;
    const delta = known ? f.length! - before.length! : 0;
    const at = Math.min(was, now);
    // Where the edit ends in the text before it: past what it deleted.
    const cut = at + Math.max(0, -delta);
    // A dismissed Mark moves with its words too, so it stays away wherever the edit was.
    if (known) shiftDismissed(ignored, at, cut, delta);
    const kept: Mark[] = [];
    const moved = new Set<Mark>();
    for (const m of marks) {
      if (m.end < at) kept.push(m);
      else if (known && m.start > cut) {
        m.start += delta;
        m.end += delta;
        kept.push(m);
        moved.add(m);
      }
    }
    if (kept.length === marks.length && !moved.size) return;
    marks = kept;
    placed = placed.filter((p) => kept.includes(p.mark) && !moved.has(p.mark));
    show();
    if (moved.size) schedulePlace(PLACE_AFTER_MS);
  }

  /** A scroll or a drag began, or the box moved or resized unheard: hide the Marks until a read places them again. */
  function moving() {
    if (!marks.length) return;
    lostTries = 0;
    if (placed.length) layer.setHidden(true);
    schedulePlace(SETTLE_MS);
  }

  /** The Mark the caret is in, if it still reads as it did when checked. */
  function at(f: NativeField): MarkAtCaret | null {
    if (f.offset === null || !frame || !sameBox(box, f)) return null;
    const caret = f.offset;
    for (const { mark, boxes } of placed) {
      if (caret < mark.start || caret >= mark.end || !mark.candidates.length) continue;
      const before = mark.text.slice(0, caret - mark.start);
      const after = mark.text.slice(caret - mark.start);
      // Rust sends a window of text around the caret, which may be shorter than the Mark.
      const fits = (a: string, b: string) => a.startsWith(b) || b.startsWith(a);
      const reversed = (s: string) => Array.from(s).reverse().join("");
      if (!fits(reversed(before), reversed(f.before)) || !fits(after, f.after)) continue;
      const first = boxes[0];
      return {
        mark,
        before,
        after,
        anchor: { left: frame.left + first.left, top: frame.top + first.top, height: first.height },
      };
    }
    return null;
  }

  /** Light up the Mark the Island is open for, or none. */
  function setActive(mark: Mark | null) {
    active = mark;
    layer.setActive(mark);
  }

  /** Esc on a Mark's help: it stays away while the box is the same. */
  function ignore(mark: Mark) {
    ignored.add(keyOf(mark));
    marks = marks.filter((m) => m !== mark);
    placed = placed.filter((p) => p.mark !== mark);
    if (active === mark) active = null;
    show();
  }

  /** What counts as a mistake changed: the Marks on show were found under the old rules. */
  function recheck() {
    fresh = true;
    if (box) scheduleCheck(0);
  }

  // Marks switched off (or Pebble paused, or off in this app), or drawn another way.
  store.subscribe(() => {
    if (box && !on(last)) {
      box = null;
      clear();
    } else if (placed.length) {
      layer.setStyle(store.get().prefs.markStyle);
    }
  });

  /** Check again when the rules change. Returns a stop. */
  function watch(): () => void {
    const stops = [
      settings.grammarEnabled.watch(recheck),
      settings.englishVariant.watch(recheck),
      settings.languages.watch(recheck),
      settings.license.watch(recheck),
      settings.personalWords.watch(recheck),
    ];
    return () => stops.forEach((stop) => stop());
  }

  return { onField, moving, at, setActive, ignore, watch, visible: () => visible };
}

export type DesktopMarks = ReturnType<typeof createMarks>;
