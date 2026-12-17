import { dismissedKey as keyOf } from "@/lib/marks/dismissed";
import { MarksLayer, type PlacedMark } from "@/lib/marks/layer";
import { CHECK_AFTER_MS } from "@/lib/marks/timing";
import type { Mark } from "@/lib/marks/types";
import { boxText, markBoxes, markCovers } from "~/native";
import type { FieldEvent, MarkSpan, NativeField, NativeRect } from "~/native";
import { checkBox } from "./box-lang";
import { watchCovers } from "./covers";
import { holdTyping } from "./hold";
import {
  type Box,
  changesLines,
  dismissedPerBox,
  type MarkAtCaret,
  markAt,
  type Part,
  perBox,
  scrolledUnder,
  sameBox,
  sameMark,
  shiftMarks,
  wholeWords,
} from "./mark-keys";
import { type MarkBoxes, measureFirst, measureRest, placedFrom, regionOf, standAt } from "./placing";
import { watchMarkRules } from "./prefs";
import { createShifted } from "./shifted";
import type { IslandStore } from "./store";

/** Back in a box whose Marks were kept, it's checked again at most this long after (typing: `CHECK_AFTER_MS`). */
const BACK_CHECK_MS = 3000;
/** After the caret or the box moved, this long before the Marks are placed again. */
const PLACE_AFTER_MS = 40;
/** After a scroll or a drag, the Marks come back this long after the last of it, if no read brought them sooner. */
const SETTLE_MS = 250;
/** Text past this is checked only around the caret. */
const MAX_CHECK = 20_000;
/** How far past the box a Mark may draw (an underline below the last line). */
const SPILL = 8;
const NO_COVERS: NativeRect[] = [];
/** Retries: a box that can't be measured (its window mid-animation, a Space switching), a read that timed out. */
const LOST_RETRY_MS = 250;
const LOST_TRIES = 20;
const READ_TRIES = 5;
/** How many boxes' dismissed Marks are remembered. */
const REMEMBERED_BOXES = 50;

export type { MarkAtCaret };

/**
 * Marks in the box being written in, in another app: its text is checked
 * after a pause in typing, and Rust says where each Mark's words are on
 * screen. The shared `MarksLayer` draws them in the Island's window, over a
 * stand-in for the box that clips them to the part on screen. A Mark's
 * offsets here count from the start of the box, not of the text checked.
 */
export function createMarks(store: IslandStore, changed: () => void, drawn: () => void) {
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
  let visible = false;
  let active: Mark | null = null;
  let typedAt = 0;
  /** Where the text sat when the Marks on show were measured, as Rust numbers it. */
  let view = -1;
  /** The box was too long to check whole, so only this part, around the caret or in sight, was. */
  let windowed: Part = null;
  /** The rules changed: the next check's Marks replace the ones on show, even where they match. */
  let fresh = false;
  /** Differs from the extension (one Mark by its place, not every like it on the page; each OS its own): the Marks dismissed, per box. */
  const ignoredFor = dismissedPerBox(REMEMBERED_BOXES);
  let ignored = new Set<string>();
  /** The Marks of the boxes the writer left, and how long each box was: back in one unchanged, they show at once. */
  const left = perBox<{ marks: Mark[]; windowed: Part; length: number }>(REMEMBERED_BOXES);
  /** Tries at placing Marks the box couldn't be measured for, and at reading a box whose app didn't answer in time. */
  let lostTries = 0;
  let readTries = 0;
  const shifted = createShifted(() => {
    const next = shifted.expire(placed);
    if (next === placed) return;
    placed = next;
    if (view !== -1) show();
  });
  // Each check and each placing has a number: an answer for an older one is dropped.
  let checks = 0;
  let placings = 0;
  let checkPlaced = false; // A check waits for the next placing to draw, as its read would cut the measuring short.
  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  /** The read on its way: Rust reads one box at a time, so a check asked for meanwhile waits for it rather than queue behind it. */
  let reading: Promise<unknown> | null = null;
  let placeTimer: ReturnType<typeof setTimeout> | undefined;
  /** Rust stops a measuring on its way when another is asked for, so a placing per key doesn't pile up ahead of a check's read. */
  const measure = (spans: MarkSpan[]) => markBoxes(spans).catch(() => null);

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
    if (now) coversWatch.start();
    else coversWatch.stop();
    if (now !== visible) {
      visible = now;
      changed();
    }
  }

  /** Draw only where no other window is in front of the box; the Island hears what is. */
  function cut() {
    // A tint stays inside its line, so it stops at the box: a line cut off at the bottom doesn't spill onto a status bar.
    layer.setRegion(regionOf(frame, covers, store.get().prefs.markStyle === "tint" ? 0 : SPILL));
    if ((covers ?? NO_COVERS) !== store.get().covers) store.set({ covers: covers ?? NO_COVERS });
  }

  const coversWatch = watchCovers(
    () => markCovers().catch(() => covers),
    (got, asked) => {
      // A placing since brought its own.
      if (asked !== placings || !placed.length || JSON.stringify(got) === JSON.stringify(covers)) return;
      covers = got;
      cut();
    },
    () => placings,
  );

  function clear() {
    clearTimeout(checkTimer);
    clearTimeout(placeTimer);
    shifted.clear();
    checks++;
    placings++;
    checkPlaced = false;
    windowed = null;
    marks = [];
    placed = [];
    active = null;
    coversWatch.stop();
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
    checkPlaced = false;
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
    const { text, offset, part } = wholeWords(got.text, got.offset, last?.length ?? null, MAX_CHECK);
    windowed = part;
    const result = await checkBox(box, text).catch(() => null);
    if (mine !== checks || !result) return;
    const caret = last?.offset ?? -1;
    const shown = new Map(fresh ? [] : marks.map((m) => [sameMark(m), m]));
    fresh = false;
    const found = result.marks
      .map((m) => ({ ...m, start: m.start + offset, end: m.end + offset }))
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
    // A scroll is judged by Marks measured where they are now, not ones an edit moved and that aren't measured again.
    const scrolled = view === -1 ? placed.filter((p) => !shifted.holds(p.mark)) : [];
    const near = await measureFirst(list, scrolled, last?.offset ?? null, typedAt, measure);
    if (mine !== placings || list !== marks) return;
    if (near) draw(list, near);
    const got = await measure(spans);
    if (mine !== placings || list !== marks) return;
    if (!got) return lost();
    lostTries = 0;
    draw(list, got);
    if (checkPlaced) scheduleCheck(CHECK_AFTER_MS);
    await measureRest(
      spans,
      got,
      measure,
      () => mine === placings && list === marks,
      (more) => draw(list, more),
    );
  }

  function draw(list: Mark[], got: MarkBoxes) {
    // Measuring cut short (a key, a read waiting): the Marks it didn't reach stay where they were, unless the text moved.
    const keep = got.more && got.view === view ? placed : [];
    view = got.view;
    frame = got.frame;
    covers = got.covers;
    const measured = new Set(list.filter((_, i) => got.boxes[i]?.length));
    placed = shifted.restore(measured, placedFrom(list, got, keep), got.view, Date.now());
    show();
    drawn();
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
    // Linux: just after a key the box's text is out of date for a moment, but it's the same box.
    if (!event.field && event.stale && sameBox(box, event.stale)) return;
    const before = last;
    const f = event.field;
    last = f;
    // Leaving the box: its Marks are kept for when the writer comes back.
    if (box && (!on(f) || !sameBox(box, f)) && before?.length != null && (marks.length || windowed)) {
      left.set(box, { marks, windowed, length: before.length });
    }
    if (!on(f)) {
      box = null;
      return clear();
    }
    if (!sameBox(box, f)) {
      clear();
      lostTries = 0;
      ignored = ignoredFor(f);
      box = { app: f.app, title: f.title };
      // A long document takes seconds to read and check again: its Marks are placed first, if its length says it's as it was.
      const back = left.take(box);
      if (back && back.length === f.length) {
        marks = back.marks.filter((m) => !ignored.has(keyOf(m)));
        windowed = back.windowed;
        checkPlaced = true;
        scheduleCheck(BACK_CHECK_MS);
        return void place();
      }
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
    // The caret left the part of a long box that was checked (a jump to its top or end): its new part is checked.
    if (windowed && f.offset !== null && (f.offset < windowed.from || f.offset > windowed.to)) {
      return scheduleCheck(PLACE_AFTER_MS);
    }
    // The caret moved, or the box did: the Marks follow the text on screen, once a scroll settles.
    if (scrolledUnder(before, f)) return moving();
    if (marks.length) schedulePlace(PLACE_AFTER_MS);
  }

  /**
   * An edit between two reads: the Marks it moved are placed again at once (Rust checks each still
   * holds its words). Meanwhile they stay on show where they were (`shifted`), unless the edit
   * added or took a line, which moves every line below it: then they hide until measured.
   */
  function shiftForEdit(before: NativeField | null, f: NativeField) {
    const { kept, moved } = shiftMarks(marks, ignored, before, f);
    if (kept.length === marks.length && !moved.size) return;
    marks = kept;
    const lines = changesLines(before, f);
    if (!lines) shifted.hold(placed, moved, view);
    placed = placed.filter((p) => kept.includes(p.mark) && !(lines && moved.has(p.mark)));
    // A scroll is settling: the Marks stay hidden until it's placed them.
    if (view !== -1) show();
    if (moved.size) schedulePlace(PLACE_AFTER_MS);
  }

  /** A scroll or a drag began, or the box moved or resized unheard: hide the Marks until a read places them again. */
  function moving() {
    if (!marks.length && !windowed) return;
    lostTries = 0;
    // A measuring on its way may have been taken before the text moved: its answer is dropped.
    placings++;
    view = -1;
    if (placed.length) layer.setHidden(true);
    // Where it stops, a long box's part in sight may be past what was checked: read it again once placed.
    if (windowed) {
      checkPlaced = true;
      scheduleCheck(SETTLE_MS + BACK_CHECK_MS);
    }
    schedulePlace(SETTLE_MS);
  }

  /** The Mark the caret is in, if it still reads as it did when checked and is measured where it is now. */
  function at(f: NativeField): MarkAtCaret | null {
    if (!frame || !sameBox(box, f)) return null;
    return markAt(
      placed.filter((p) => !shifted.holds(p.mark)),
      frame,
      f,
    );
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
  const watch = () => watchMarkRules(recheck);

  return { onField, moving, at, setActive, ignore, watch, visible: () => visible };
}

export type DesktopMarks = ReturnType<typeof createMarks>;
