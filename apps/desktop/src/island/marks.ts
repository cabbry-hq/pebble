import type { CaretRect } from "@/lib/field/caret";
import { dismissedKey as keyOf, shiftDismissed } from "@/lib/marks/dismissed";
import { MarksLayer, type PlacedMark } from "@/lib/marks/layer";
import { subtract } from "@/lib/marks/region";
import type { Mark } from "@/lib/marks/types";
import { request } from "@/lib/messages";
import * as settings from "@/lib/storage";
import { boxText, markBoxes, markCovers, type FieldEvent, type NativeField, type NativeRect } from "~/native";
import { holdTyping } from "./hold";
import { type Box, dismissedPerBox, sameBox, sameMark } from "./mark-keys";
import { type MarkBoxes, measureRest, placedFrom, standAt } from "./placing";
import type { IslandStore } from "./store";

/** Typing pauses this long before the box is checked. */
const CHECK_AFTER_MS = 200;
/** After the caret or the box moved, this long before the Marks are placed again. */
const PLACE_AFTER_MS = 40;
/** After a scroll or a drag, the Marks come back this long after the last of it, if no read brought them sooner. */
const SETTLE_MS = 250;
/** Text past this is checked only around the caret. */
const MAX_CHECK = 20_000;
/** While Marks show, how often to ask which windows are in front of the box. */
const COVERS_EVERY_MS = 250;
/** How far past the box a Mark may draw (an underline below the last line). */
const SPILL = 8;
/**
 * When the box can't be measured (its window mid-animation, a Space switching), how soon to try again, and how
 * often; how often a read of its text that timed out (an app busy after a long paste) is tried again.
 */
const LOST_RETRY_MS = 250;
const LOST_TRIES = 20;
const READ_TRIES = 5;
/** How many boxes' dismissed Marks are remembered. */
const REMEMBERED_BOXES = 50;

/** The Mark the caret is in, its text either side of the caret, and where its first line is. */
export interface MarkAtCaret {
  mark: Mark;
  before: string;
  after: string;
  anchor: CaretRect;
}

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
  /** The box was too long to check whole, so only the part around the caret or in sight was. */
  let windowed = false;
  /** The rules changed: the next check's Marks replace the ones on show, even where they match. */
  let fresh = false;
  /** The Marks the writer dismissed, per box: they stay away when the writer comes back to it from another app. */
  const ignoredFor = dismissedPerBox(REMEMBERED_BOXES);
  let ignored = new Set<string>();
  /** Tries left at placing Marks the box couldn't be measured for. */
  let lostTries = 0;
  /** Tries left at reading a box whose app didn't answer in time. */
  let readTries = 0;
  // Each check and each placing has a number: an answer for an older one is dropped.
  let checks = 0;
  let placings = 0;
  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  /** The read on its way: Rust reads one box at a time, so a check asked for meanwhile waits for it rather than queue behind it. */
  let reading: Promise<unknown> | null = null;
  let placeTimer: ReturnType<typeof setTimeout> | undefined;

  const on = (f: NativeField | null): f is NativeField => {
    const { prefs } = store.get();
    return !!f && prefs.marks && !prefs.offIn.includes(f.app);
  };

  function show() {
    layer.setStyle(store.get().prefs.markStyle);
    if (frame) standAt(stand, frame);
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
    windowed = false;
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
    await reading;
    if (mine !== checks) return;
    const read = boxText(MAX_CHECK).catch(() => undefined);
    reading = read;
    const got = await read;
    if (mine !== checks) return;
    // The app didn't answer in time: the Marks stay as they were checked, placed where they are now, and it's asked again.
    if (got === undefined) {
      if (readTries++ < READ_TRIES) scheduleCheck(LOST_RETRY_MS);
      return place();
    }
    readTries = 0;
    if (!got || got.app !== box.app) return clear();
    // Rust reads a whole window's worth when it can't read the whole box.
    windowed = got.text.length >= MAX_CHECK;
    const result = await request("marks:check", { text: got.text, lang: undefined }).catch(() => null);
    if (mine !== checks || !result) return;
    const caret = last?.offset ?? -1;
    const shown = new Map(fresh ? [] : marks.map((m) => [sameMark(m), m]));
    fresh = false;
    const found = result.marks
      .map((m) => ({ ...m, start: m.start + got.offset, end: m.end + got.offset }))
      .map((m) => shown.get(sameMark(m)) ?? m)
      .filter((m) => !ignored.has(keyOf(m)));
    const { now, held, wait } = holdTyping(found, caret, Date.now() - typedAt);
    marks = now;
    // A key before then schedules a check of its own, which clears this timer.
    if (held.length) checkTimer = setTimeout(() => release(mine, held), wait);
    await place();
  }

  /** The writer stopped on the word the caret is in: its Marks from that check show, with no new read. */
  function release(mine: number, held: Mark[]) {
    if (mine !== checks) return;
    marks = [...marks, ...held];
    void place();
  }

  async function place() {
    const mine = ++placings;
    const list = marks;
    // A long box is still measured with no Marks in its checked part, so Rust tells when it scrolls.
    if (!list.length && !windowed) {
      placed = [];
      return show();
    }
    const spans = list.map(({ start, end, text }) => ({ start, end, text }));
    const got = await markBoxes(spans).catch(() => null);
    if (mine !== placings || list !== marks) return;
    if (!got) return lost();
    lostTries = 0;
    draw(list, got);
    await measureRest(
      spans,
      got,
      () => mine === placings && list === marks,
      (more) => draw(list, more),
    );
  }

  function draw(list: Mark[], got: MarkBoxes) {
    frame = got.frame;
    covers = got.covers;
    placed = placedFrom(list, got);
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
    if (!marks.length && !windowed) return;
    lostTries = 0;
    if (placed.length) layer.setHidden(true);
    // Where it stops, a long box's part in sight may be past what was checked: read it again.
    if (windowed) scheduleCheck(SETTLE_MS);
    else schedulePlace(SETTLE_MS);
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
