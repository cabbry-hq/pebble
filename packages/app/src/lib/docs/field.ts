import type { CaretRect, FieldBox } from "@/lib/field/caret";
import { drawnChanged, type DrawnField } from "@/lib/field/drawn";
import { gapAfter, wordBefore } from "@/lib/field/edit";
import type { TargetText, WordAtCaret } from "@/lib/field/field";
import { askDocs, type DocsReading } from "./bridge";
import { blankCode, inCode } from "./code";
import {
  indexAt,
  linesOf,
  nearestRun,
  place,
  sectionAt,
  spanBoxes,
  type CaretHint,
  type Line,
  type Run,
} from "./drawing";
import { pasteText, pressKeys } from "./input";
import {
  caretOf,
  EDITOR,
  fieldOrigin,
  PAGE_TEXT,
  PAGES,
  readMutations,
  readRuns,
  textMeasure,
  TYPING_FRAME,
} from "./page";
import type { DocsSpan } from "./wire";

/** A change in the text this soon after a key is the writer typing. */
const TYPED_MS = 400;
/** A paste is looked for this often, this many times, before it's given up on. */
const LAND_MS = 20;
const LAND_TRIES = 50;

/**
 * The part of the document the caret is in (the body, with no caret). Docs
 * selects only inside it (tested 2026-11-14: from the body, selecting a
 * header's words does nothing), so that is all Pebble can write to.
 */
const here = (doc: DocsReading) => sectionAt(doc.raw, doc.selection?.start ?? 1);

/** Docs makes a paragraph of each "\n" pasted. */
const pasted = (text: string) => text.replace(/\r\n?/g, "\n");

/**
 * A Google Docs document as a Field. The text, the caret and selecting come
 * from Docs itself (bridge.ts); where the text sits on screen comes from its
 * annotated canvas (drawing.ts), which Docs redraws 0.6 to 1 s after the
 * last key; writing is a paste into its typing box (input.ts).
 */
class DocsField implements DrawnField {
  readonly keys: Window;
  /** The document as the last change told about it. */
  private told: DocsReading | null;
  private keyAt = 0;
  private timer: number | undefined;
  private drawn: { v: number; runs: Run[]; lines: Line[] } | null = null;
  private readonly measure = textMeasure();
  private readonly observer: MutationObserver;
  private readonly stops: (() => void)[] = [];

  constructor(
    readonly el: HTMLElement,
    readonly box: HTMLElement,
  ) {
    const keys = box.ownerDocument.defaultView ?? window;
    this.keys = keys;
    const listen = (type: string, ms: number) => {
      const fn = (e: Event) => {
        if (e.isTrusted) this.typed(ms);
      };
      keys.addEventListener(type, fn, true);
      this.stops.push(() => keys.removeEventListener(type, fn, true));
    };
    // Docs has a key in its text by the next task (tested 2026-11-13); a paste, a cut or composed text a moment later.
    listen("keydown", 0);
    for (const type of ["paste", "cut", "drop", "compositionend"]) listen(type, 80);
    this.observer = new MutationObserver((records) => {
      const seen = readMutations(records);
      const moved = seen.redrawn || seen.moved;
      if (moved) this.drawn = null;
      // The text reads the same but sits somewhere else: Marks measure again.
      if (!this.refresh() && moved) drawnChanged(this, "text");
    });
    this.observer.observe(el, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-label", "style"],
    });
    this.told = askDocs();
  }

  destroy(): void {
    this.observer.disconnect();
    window.clearTimeout(this.timer);
    this.stops.forEach((stop) => stop());
  }

  private typed(ms: number): void {
    this.keyAt = performance.now();
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.refresh(), ms);
  }

  /** Read the document again and tell what changed in it. True when something did. */
  private refresh(): boolean {
    const before = this.told;
    const now = askDocs();
    if (!now) return false;
    this.told = now;
    if (!before || before.v !== now.v) {
      drawnChanged(this, performance.now() - this.keyAt < TYPED_MS ? "typed" : "text");
      return true;
    }
    const [a, b] = [before.selection, now.selection];
    if (a?.start === b?.start && a?.end === b?.end) return false;
    drawnChanged(this, "caret");
    // Into the header or back out of it: other text can be written to now, so other Marks show.
    if (here(now).start !== here({ ...now, selection: a }).start) drawnChanged(this, "text");
    return true;
  }

  /** For Marks: code blocks blanked out (see ./code.ts). */
  text(): string {
    return blankCode(askDocs()?.text ?? "");
  }

  caret(): number | null {
    const at = askDocs()?.selection;
    return at && at.start === at.end ? at.start : null;
  }

  /** Where Docs drew the text, found in the text as it reads now. */
  private drawing(): { runs: Run[]; lines: Line[] } {
    const doc = askDocs();
    if (!doc) return { runs: [], lines: [] };
    if (this.drawn?.v !== doc.v) {
      const runs = readRuns(this.el);
      this.drawn = { v: doc.v, runs, lines: linesOf(place(doc.raw, runs, this.caretHint(doc, runs))) };
    }
    return this.drawn;
  }

  /** The caret in a piece of drawn text, when it is in one. */
  private caretHint(doc: DocsReading, runs: Run[]): CaretHint | undefined {
    const at = doc.selection;
    const caret = caretOf(this.el);
    if (!at || at.start !== at.end || !caret?.shown) return undefined;
    const origin = fieldOrigin(this.el);
    const x = caret.box.left - origin.x;
    const y = caret.box.top + caret.box.height / 2 - origin.y;
    const run = runs.findIndex(
      (r) => y > r.top && y < r.top + r.height && x >= r.left - 1 && x <= r.left + r.width + 1,
    );
    if (run < 0) return undefined;
    return { offset: at.start, run, index: indexAt(runs[run], x - runs[run].left, this.measure) };
  }

  /** Where each span sits. None for a span outside the part the caret is in, which can't be written to: no Mark shows there. */
  boxes(spans: readonly { start: number; end: number }[]): FieldBox[][] {
    const doc = askDocs();
    if (!doc) return spans.map(() => []);
    const part = here(doc);
    const boxes = spanBoxes(this.drawing().lines, spans, this.measure);
    return boxes.map((box, i) => (spans[i].start >= part.start && spans[i].end <= part.end ? box : []));
  }

  /** The pages the text is drawn on; the pill by a selection and the rest of Docs' UI aren't. */
  drawsAt(hit: Element): boolean {
    return !!hit.closest(PAGES);
  }

  wordAtCaret(): WordAtCaret | null {
    const doc = askDocs();
    const at = doc?.selection;
    if (!doc || !at || at.start !== at.end || inCode(doc.text, at.start)) return null;
    const hit = wordBefore(doc.text, at.start);
    return hit ? { word: hit.word, start: hit.start, end: at.start } : null;
  }

  wordRect(word: WordAtCaret): CaretRect | null {
    const caret = caretOf(this.el);
    if (caret && this.caret() === word.end) {
      // The word ends at the caret, which Docs moves at once (its drawing of the word comes later):
      // the word starts its own width before it, in the font of the text beside it.
      const origin = fieldOrigin(this.el);
      const { left, top, height } = caret.box;
      const near = nearestRun(this.drawing().runs, left - origin.x, top + height / 2 - origin.y);
      const whole = near ? this.measure(near.font, near.text) : 0;
      const width = near && whole ? (this.measure(near.font, word.word) * near.width) / whole : 0;
      return { left: left - width, top, height };
    }
    const box = this.boxes([word])[0]?.[0];
    if (!box) return this.caretRect();
    const origin = fieldOrigin(this.el);
    return { left: origin.x + box.left, top: origin.y + box.top, height: box.height };
  }

  caretRect(): CaretRect | null {
    // With text selected Docs hides its caret, but keeps it where the selection ends.
    const box = caretOf(this.el)?.box;
    return box ? { left: box.left, top: box.top, height: box.height } : null;
  }

  stillHas(word: WordAtCaret): boolean {
    return askDocs()?.text.slice(word.start, word.end) === word.word;
  }

  /**
   * Put `text` over `start`–`end`: select it, then paste. Docs trims the
   * spaces at a pasted text's ends, so those are typed as keys around it. It
   * takes keys at once but a paste a moment later, wherever the caret is by
   * then: the spaces after the text, and `then` (putting the caret back),
   * wait for the text to change.
   */
  private write(start: number, end: number, text: string, then?: () => void): boolean {
    if (!askDocs()) return false;
    this.box.focus({ preventScroll: true });
    const picked = askDocs({ start, end })?.selection;
    if (picked?.start !== start || picked.end !== end) return false;
    // What changes next is Pebble's writing, not the writer's typing.
    this.keyAt = 0;
    const [, lead = "", core = "", trail = ""] = /^( *)([\s\S]*?)( *)$/.exec(text) ?? [];
    pressKeys(this.box, lead);
    const done = () => {
      pressKeys(this.box, trail);
      then?.();
      this.refresh();
    };
    // Only spaces, already typed over the selection; or nothing to write and nothing to delete.
    if (!core && (lead || start === end)) return (done(), true);
    const sent = askDocs()?.v;
    pasteText(this.box, core);
    let tries = 0;
    const landed = () => {
      if (askDocs()?.v === sent && ++tries < LAND_TRIES) window.setTimeout(landed, LAND_MS);
      else done();
    };
    window.setTimeout(landed, 0);
    return true;
  }

  replaceWord(word: WordAtCaret, text: string): void {
    if (!this.stillHas(word)) return;
    const at = askDocs()?.selection;
    const grew = text.length - (word.end - word.start);
    const after = (offset: number) => (offset >= word.end ? offset + grew : Math.min(offset, word.start));
    // A Mark fixed away from the caret: the caret goes back where the writer had it.
    const back =
      at && (at.end < word.start || at.start > word.end) ? { start: after(at.start), end: after(at.end) } : null;
    this.write(word.start, word.end, text, back ? () => void askDocs(back) : undefined);
  }

  /** The selection; with none, the paragraph the caret is in (a whole document is more than a Rewrite takes). */
  captureTarget(): TargetText | null {
    const doc = askDocs();
    const at = doc?.selection;
    if (!doc || !at) return null;
    let { start, end } = at;
    if (start === end) {
      start = doc.text.lastIndexOf("\n", start - 1) + 1;
      const next = doc.text.indexOf("\n", end);
      end = next < 0 ? doc.text.length : next;
    }
    return { text: doc.text.slice(start, end), whole: false, start, end, caret: at.end };
  }

  /** Where the target is now: where it was, or (text added above it meanwhile) the one place that reads the same. */
  private find(target: TargetText): DocsSpan | null {
    const text = askDocs()?.text;
    const { start, end } = target;
    if (text === undefined || start === undefined || end === undefined) return null;
    if (text.slice(start, end) === target.text) return { start, end };
    const at = target.text ? text.indexOf(target.text) : -1;
    if (at < 0 || text.indexOf(target.text, at + 1) >= 0) return null;
    return { start: at, end: at + target.text.length };
  }

  targetIntact(target: TargetText): boolean {
    return !!this.find(target);
  }

  replaceTarget(target: TargetText, text: string): TargetText | null {
    const at = this.find(target);
    return at ? this.put(at.start, at.end, "", pasted(text)) : null;
  }

  insertAtCaret(target: TargetText, text: string): TargetText | null {
    const doc = askDocs();
    if (!doc) return null;
    const at = Math.min(target.caret ?? doc.selection?.end ?? doc.text.length, doc.text.length);
    return this.put(at, at, gapAfter(doc.text[at - 1], text), pasted(text));
  }

  /** Write a Rewrite after `gap`, and say where it will sit once Docs has taken it. */
  private put(start: number, end: number, gap: string, text: string): TargetText | null {
    if (!this.write(start, end, gap + text)) return null;
    const from = start + gap.length;
    return { text, whole: false, start: from, end: from + text.length, caret: from + text.length };
  }

  saveSelection(): () => void {
    const at = askDocs()?.selection;
    return () => {
      this.box.focus({ preventScroll: true });
      if (at) askDocs(at);
    };
  }
}

let field: DocsField | null = null;

/** The document as a Field, once Docs has drawn it and answers for its text. */
function fieldIn(frame: HTMLIFrameElement): DocsField | null {
  const editor = document.querySelector<HTMLElement>(EDITOR);
  const box = frame.contentDocument?.querySelector<HTMLElement>("[contenteditable=true]");
  if (!editor || !box || !editor.querySelector(PAGE_TEXT) || !askDocs()) return null;
  if (field?.el !== editor || field.box !== box) {
    field?.destroy();
    field = new DocsField(editor, box);
  }
  return field;
}

let watching = false;
let retry: number | undefined;

/**
 * Focus going into Docs' typing frame fires no event in the page around it,
 * so the frame's own window is listened to. Docs makes the frame while it
 * boots and focuses it before the first page is drawn: both are waited for.
 */
function watch(tries = 0): void {
  if (watching) return;
  const frame = document.querySelector<HTMLIFrameElement>(`iframe.${TYPING_FRAME}`);
  const inside = frame?.contentWindow;
  if (!frame || !inside) {
    if (tries < 120) window.setTimeout(() => watch(tries + 1), 500);
    return;
  }
  watching = true;
  const focusMoved = (left = 40) => {
    window.clearTimeout(retry);
    const found = fieldIn(frame);
    if (found) drawnChanged(found, "focus");
    else if (document.activeElement === frame && left > 0) retry = window.setTimeout(() => focusMoved(left - 1), 500);
  };
  inside.addEventListener("focus", () => focusMoved());
  inside.addEventListener("blur", () => focusMoved());
  focusMoved();
}

/** The document the writer is typing in, on a Google Docs page. For the site rule. */
export function docsField(): DrawnField | null {
  if (window !== window.top) return null;
  watch();
  const frame = document.activeElement;
  if (!(frame instanceof HTMLIFrameElement) || !frame.classList.contains(TYPING_FRAME)) return null;
  return fieldIn(frame);
}
