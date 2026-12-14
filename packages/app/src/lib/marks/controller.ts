import type { CaretRect } from "@/lib/field/caret";
import { drawnField, onDrawnChange, type DrawnChange } from "@/lib/field/drawn";
import { focusedEditable, type WordAtCaret } from "@/lib/field/field";
import { listenFocusIn } from "@/lib/field/focus-in";
import { pollFocus } from "@/lib/field/focus-poll";
import type { MarkStyle } from "@/lib/storage";
import { fieldGone } from "./gone";
import { MarksLayer, type PlacedMark } from "./layer";
import { measure } from "./measure";
import { anchorOf, hitTest } from "./placed";
import { Spellcheck } from "./quiet";
import { shiftMarks } from "./shift";
import { caretOffset, locate, readFieldText, sameTarget, type FieldText } from "./text";
import type { Mark, MarksResult } from "./types";

/** Typing pauses this long before the text is checked. */
const CHECK_AFTER_MS = 450;
/** The pointer rests on a Mark this long before it opens (passing over doesn't). */
const HOVER_MS = 60;
/** The pointer may leave a Mark this long, on its way to the Island, before it closes. */
const LEAVE_MS = 300;
/** A Mark on the word just typed waits this long after the last key before it shows. */
const HOLD_MS = 2000;
/** Text past this is checked only around the caret. */
const MAX_CHECK = 20_000;
/**
 * A page can set a text box's value from script with no event at all (a chat
 * clearing its box after Send), or fade out the dialog a Field is in: while
 * Marks show, the Field is looked at this often.
 */
const WATCH_MS = 200;

const isTextControl = (el: HTMLElement): el is HTMLInputElement | HTMLTextAreaElement =>
  el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;

export interface MarksHost {
  /** Ask the background for Marks. */
  check(text: string, lang: string | undefined): Promise<MarksResult>;
  /** Show help for a Mark: the pointer rested on it, or the caret went into it. */
  /** `field` is the Field the Mark is in, which may no longer have focus. */
  open(mark: Mark, word: WordAtCaret, anchor: () => CaretRect | null, via: "hover" | "caret", field: HTMLElement): void;
  /** The pointer or caret left the Mark that was opened. */
  leave(via: "hover" | "caret"): void;
  /** The Field Marks held is gone: removed, locked, hidden or fading out. */
  gone(field: HTMLElement): void;
  /** Whether a pointer event is over Pebble's own UI (the Island). */
  overOwnUi(e: PointerEvent): boolean;
}

/**
 * Marks for the Field being written in: reads its text, checks it after a
 * pause, keeps Marks lined up while the writer types, draws them, and opens
 * help when the pointer rests on one or the caret goes into one.
 */
export class MarksController {
  private readonly layer: MarksLayer;
  private el: HTMLElement | null = null;
  private ft: FieldText = { text: "" };
  private marks: Mark[] = [];
  private placed: PlacedMark[] = [];
  private on = false;
  private seq = 0;
  private checkTimer: number | undefined;
  private measureFrame = 0;
  private placeFrame = 0;
  private typedAt = 0;
  private readonly ignored = new Set<string>();
  private resize: ResizeObserver;
  /** Rich text: every change to the Field's nodes, input event or not (editors handle cut, paste and Enter themselves). */
  private mutations = new MutationObserver(() => this.reread());
  /** The Field turning locked or hidden (a chat box disabled while it sends). */
  private locks = new MutationObserver(() => this.remeasure());
  private watchTimer: number | undefined;
  private composing = false;
  private hoverTimer: number | undefined;
  private leaveTimer: number | undefined;
  private hovered: Mark | null = null;
  private overUi = false;
  private opened: { mark: Mark; via: "hover" | "caret"; word: WordAtCaret } | null = null;
  private readonly spellcheck = new Spellcheck();
  private readonly stops: (() => void)[] = [];

  constructor(
    private readonly shadow: ShadowRoot,
    private readonly host: MarksHost,
  ) {
    this.layer = new MarksLayer(shadow);
    this.resize = new ResizeObserver(() => {
      this.syncValue();
      this.remeasure();
    });
    const listen = <K extends keyof WindowEventMap>(
      target: Window | Document,
      type: K,
      fn: (e: WindowEventMap[K]) => void,
      opts: AddEventListenerOptions,
    ) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.stops.push(() => target.removeEventListener(type, fn as EventListener, opts));
    };
    // Between two boxes in one shadow root too, which the document never hears.
    this.stops.push(listenFocusIn(() => this.follow()));
    listen(document, "input", (e) => this.onInput(e), { capture: true });
    // A key that sends (Enter) often clears the box from script: look right after.
    listen(document, "keyup", () => this.syncValue(), { capture: true });
    listen(document, "compositionstart", () => (this.composing = true), { capture: true });
    listen(document, "compositionend", () => (this.composing = false), { capture: true });
    listen(document, "selectionchange", () => this.onCaret(), {});
    listen(window, "pointermove", (e) => this.onPointer(e), { capture: true, passive: true });
    listen(window, "scroll", () => this.schedulePlace(), { capture: true, passive: true });
    listen(window, "resize", () => this.remeasure(), { passive: true });
    // Full screen moves the Field, or covers it (the session raises the layer again).
    const onFullscreen = () => this.onFullscreen();
    document.addEventListener("fullscreenchange", onFullscreen);
    this.stops.push(() => document.removeEventListener("fullscreenchange", onFullscreen));
    this.stops.push(onDrawnChange((field, change) => this.onDrawn(field.el, change)));
    this.stops.push(
      pollFocus(
        () => !this.on || !!this.el,
        () => this.follow(),
      ),
    );
  }

  /** A Field that draws its own text (Google Docs) fires none of the page's events: it tells its changes itself. */
  private onDrawn(el: HTMLElement, change: DrawnChange) {
    if (change === "focus") return this.follow();
    if (el !== this.el) return;
    if (change === "caret") return this.onCaret();
    if (change === "typed") this.typedAt = performance.now();
    this.reread();
  }

  /** Turn Marks on or off (the setting, or the site being off). */
  setEnabled(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    if (on) this.follow();
    else this.detach();
  }

  /** How Marks are drawn (a setting). */
  setStyle(style: MarkStyle): void {
    this.layer.setStyle(style);
  }

  /** The writer dismissed this Mark: don't show it (or its word) again here. */
  ignore(mark: Mark): void {
    this.ignored.add(keyOf(mark));
    this.marks = this.marks.filter((m) => keyOf(m) !== keyOf(mark));
    if (this.opened?.mark === mark) this.opened = null;
    this.remeasure();
  }

  /** Check the Field again now: a setting that decides what's a mistake changed. */
  recheck(): void {
    if (this.el) this.scheduleCheck(0);
  }

  /** The Island closed: nothing is open any more. */
  closed(): void {
    this.opened = null;
    this.layer.setActive(this.hovered);
  }

  destroy(): void {
    this.detach();
    this.stops.forEach((stop) => stop());
    this.layer.destroy();
  }

  private follow() {
    if (!this.on) return;
    const el = focusedEditable();
    // Pebble's own Composer is no Field: the one written in keeps its Marks meanwhile.
    if (!el || el === this.el || el.getRootNode() === this.shadow || fieldGone(el)) return;
    this.detach();
    this.el = el;
    this.ft = readFieldText(el);
    this.resize.observe(el);
    const lockedBy = ["contenteditable", "readonly", "disabled", "hidden", "inert", "style", "class"];
    this.locks.observe(el, { attributes: true, attributeFilter: lockedBy });
    if (!isTextControl(el) && !drawnField(el))
      this.mutations.observe(el, { childList: true, characterData: true, subtree: true });
    if (this.ft.text.trim()) this.scheduleCheck(0);
  }

  private detach() {
    window.clearTimeout(this.checkTimer);
    window.clearTimeout(this.hoverTimer);
    window.clearTimeout(this.leaveTimer);
    window.clearInterval(this.watchTimer);
    this.watchTimer = undefined;
    this.mutations.disconnect();
    this.locks.disconnect();
    this.seq++;
    if (this.el) this.resize.unobserve(this.el);
    this.spellcheck.restore();
    this.el = null;
    this.marks = [];
    this.placed = [];
    this.hovered = null;
    this.opened = null;
    this.layer.clear();
  }

  private onInput(e: Event) {
    // A Field let go of while locked is typed in again, with focus never having left.
    if (!this.el) return this.follow();
    const el = this.el;
    if (!e.composedPath().includes(el)) return;
    this.typedAt = performance.now();
    this.reread();
    if ((e as InputEvent).isComposing) return;
    this.scheduleCheck(CHECK_AFTER_MS);
  }

  /**
   * Read the Field again, carry the Marks over to its new text (Marks on text
   * that went are dropped), and check it after a pause if it changed.
   */
  private reread() {
    const el = this.el;
    if (!el) return;
    const before = this.ft.text;
    // Rich text: read even when the text is the same, as an editor may have swapped the nodes holding it.
    this.ft = readFieldText(el);
    this.remeasure();
    if (this.ft.text === before) return;
    this.marks = shiftMarks(this.marks, before, this.ft.text);
    if (!this.composing) this.scheduleCheck(CHECK_AFTER_MS);
  }

  /**
   * A text box's value changed with no input event (rich text is read by the
   * MutationObserver). Nothing to do, not even measuring, when it didn't.
   */
  private onFullscreen() {
    const full = document.fullscreenElement;
    if (this.el && full && !full.contains(this.el)) this.detach();
    else this.remeasure();
  }

  private syncValue() {
    const el = this.el;
    if (el && fieldGone(el)) this.remeasure(); // Measuring a Field that went lets it go.
    else if (el && isTextControl(el) && el.value !== this.ft.text) this.reread();
  }

  /** Look at the Field while Marks show on it; nothing to go stale otherwise. */
  private watch() {
    const need = !!this.el && this.marks.length > 0;
    if (need && this.watchTimer === undefined) this.watchTimer = window.setInterval(() => this.syncValue(), WATCH_MS);
    else if (!need && this.watchTimer !== undefined) {
      window.clearInterval(this.watchTimer);
      this.watchTimer = undefined;
    }
  }

  private scheduleCheck(ms: number) {
    window.clearTimeout(this.checkTimer);
    this.checkTimer = window.setTimeout(() => void this.runCheck(), ms);
  }

  private async runCheck() {
    const el = this.el;
    if (!el) return;
    const seq = ++this.seq;
    const full = this.ft.text;
    const caret = caretOffset(el, this.ft) ?? 0;
    const from = full.length > MAX_CHECK ? Math.max(0, Math.min(caret - MAX_CHECK / 2, full.length - MAX_CHECK)) : 0;
    const sent = full.slice(from, from + MAX_CHECK);
    let result: MarksResult;
    try {
      result = await this.host.check(sent, el.closest("[lang]")?.getAttribute("lang") ?? undefined);
    } catch {
      return; // The extension reloaded; the next pause tries again.
    }
    if (seq !== this.seq || el !== this.el) return;
    this.spellcheck.set(el, result.lang !== null);
    const found = result.marks
      .map((m) => ({ ...m, start: m.start + from, end: m.end + from }))
      .filter((m) => !this.ignored.has(keyOf(m)));
    // The writer may have typed since: carry the answer over to the text as it is now.
    let fresh = shiftMarks(found, full, this.ft.text);
    // Hold back a Mark on the word still being typed, and look again once typing has paused for long enough.
    const at = caretOffset(el, this.ft);
    const since = performance.now() - this.typedAt;
    if (at !== null && since < HOLD_MS) {
      const shown = fresh.filter((m) => !(m.start <= at && at <= m.end));
      if (shown.length < fresh.length) this.scheduleCheck(HOLD_MS - since + 50);
      fresh = shown;
    }
    // Keep the objects of Marks already shown, so they don't animate in again.
    this.marks = fresh.map((m) => this.marks.find((old) => sameMark(old, m)) ?? m);
    this.remeasure();
  }

  private remeasure() {
    if (this.measureFrame) return;
    this.measureFrame = requestAnimationFrame(() => {
      this.measureFrame = 0;
      const el = this.el;
      if (!el) return;
      if (fieldGone(el)) {
        this.detach();
        return this.host.gone(el);
      }
      const opened = this.opened;
      const unplaced = opened && !this.anchorOf(opened.mark);
      this.placed = measure(el, this.ft, this.marks);
      this.layer.show(el, this.placed);
      this.watch();
      if (!opened) return;
      // The text moved, or the editor swapped the nodes holding it: help for the Mark must
      // replace it where it is now, or close. Help opened before its Mark had a box (the
      // caret into a Docs header) is placed now that it has one.
      const word = this.marks.includes(opened.mark) ? this.wordOf(opened.mark) : null;
      if (!word) {
        this.opened = null;
        this.host.leave(opened.via);
      } else if (!sameTarget(word, opened.word) || (unplaced && this.anchorOf(opened.mark)))
        this.openMark(opened.mark, opened.via);
    });
  }

  private schedulePlace() {
    if (!this.el || this.placeFrame) return;
    this.placeFrame = requestAnimationFrame(() => {
      this.placeFrame = 0;
      this.layer.place();
    });
  }

  /** The caret moved: into a Mark opens it; out of the opened one closes it. */
  private onCaret() {
    const el = this.el;
    if (!el || performance.now() - this.typedAt < 150) return;
    const at = caretOffset(el, this.ft);
    const mark = at === null ? undefined : this.marks.find((m) => m.start <= at && at <= m.end);
    // Into a Mark, or a click on the one already open by hover: the keyboard has it now.
    if (mark && (this.opened?.mark !== mark || this.opened.via === "hover")) this.openMark(mark, "caret");
    else if (!mark && this.opened?.via === "caret") {
      this.opened = null;
      this.host.leave("caret");
    }
  }

  private onPointer(e: PointerEvent) {
    if (!this.placed.length || e.pointerType === "touch") return;
    if (this.host.overOwnUi(e)) {
      // On the way to (or over) the Island it opened: keep it.
      this.overUi = true;
      window.clearTimeout(this.leaveTimer);
      return;
    }
    const leftUi = this.overUi;
    this.overUi = false;
    const mark = this.hitTest(e.clientX, e.clientY);
    if (mark === this.hovered && !leftUi) return;
    this.hovered = mark;
    window.clearTimeout(this.hoverTimer);
    this.layer.setActive(mark ?? this.opened?.mark ?? null);
    if (mark) {
      window.clearTimeout(this.leaveTimer);
      this.hoverTimer = window.setTimeout(() => this.hovered === mark && this.openMark(mark, "hover"), HOVER_MS);
    } else if (this.opened?.via === "hover") {
      window.clearTimeout(this.leaveTimer);
      this.leaveTimer = window.setTimeout(() => {
        if (this.hovered || this.overUi || this.opened?.via !== "hover") return;
        this.opened = null;
        this.host.leave("hover");
      }, LEAVE_MS);
    }
  }

  private wordOf(mark: Mark): WordAtCaret | null {
    return locate(this.ft, mark.start, mark.end, mark.text);
  }

  private openMark(mark: Mark, via: "hover" | "caret") {
    const word = this.wordOf(mark);
    if (!word || !this.el) return;
    this.opened = { mark, via, word };
    this.layer.setActive(mark);
    this.host.open(mark, word, () => this.anchorOf(mark), via, this.el);
  }

  private anchorOf(mark: Mark): CaretRect | null {
    return this.el ? anchorOf(this.el, this.placed, mark) : null;
  }

  /** No Mark under the page's own UI: the pointer is on that. */
  private hitTest(x: number, y: number): Mark | null {
    return this.el && !this.layer.covered(x, y) ? hitTest(this.el, this.placed, x, y) : null;
  }
}

const keyOf = (m: Mark) => `${m.kind}:${m.text}:${m.message ?? ""}`;
const sameMark = (a: Mark, b: Mark) => a.start === b.start && a.end === b.end && keyOf(a) === keyOf(b);
