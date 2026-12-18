import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MarksController } from "./controller";
import type { MarksHost } from "./host";
import { hitTest } from "./placed";
import { caretOffset } from "./text";
import type { Mark } from "./types";

vi.mock("@/lib/field/drawn", () => ({ drawnField: () => null, onDrawnChange: () => () => {} }));
vi.mock("@/lib/field/edit", () => ({ markTakesSpace: () => false }));
vi.mock("@/lib/field/field", () => ({ focusedEditable: () => field }));
vi.mock("@/lib/field/focus-in", () => ({ listenFocusIn: () => () => {} }));
vi.mock("@/lib/field/focus-poll", () => ({ pollFocus: () => () => {} }));
vi.mock("@/lib/field/lang", () => ({ langOf: () => undefined }));
vi.mock("./gone", () => ({ fieldGone: () => false }));
vi.mock("./layer", () => ({
  MarksLayer: class {
    show() {}
    setStyle() {}
    setActive() {}
    place() {}
    clear() {}
    destroy() {}
    covered() {
      return false;
    }
  },
}));
vi.mock("./measure", () => ({
  measure: (_el: unknown, _ft: unknown, marks: Mark[]) =>
    marks.map((mark) => ({ mark, boxes: [{ left: 0, top: 0, width: 20, height: 18 }] })),
}));
vi.mock("./placed", () => ({
  anchorOf: () => ({ left: 0, top: 0, height: 18 }),
  hitTest: vi.fn<typeof hitTest>(),
}));
vi.mock("./quiet", () => ({
  Spellcheck: class {
    set() {}
    restore() {}
  },
}));
vi.mock("./text", () => ({
  caretOffset: vi.fn<typeof caretOffset>(),
  locate: (_ft: unknown, start: number, end: number, word: string) => ({ word, start, end }),
  readFieldText: () => ({ text: "teh cat" }),
  sameTarget: () => true,
}));

/** The Field written in: only what the controller asks of it. */
const field = { getRootNode: () => ({}) } as unknown as HTMLElement;
const teh = { kind: "spelling", start: 0, end: 3, text: "teh", candidates: ["the"] } as unknown as Mark;

/** Just enough of a page for the controller to listen to. */
function stubPage() {
  class Observer {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  const timers = {
    setTimeout: (fn: () => void, ms?: number) => setTimeout(fn, ms),
    clearTimeout: (id?: number) => clearTimeout(id),
    setInterval: (fn: () => void, ms?: number) => setInterval(fn, ms),
    clearInterval: (id?: number) => clearInterval(id),
  };
  vi.stubGlobal("window", Object.assign(new EventTarget(), timers));
  vi.stubGlobal("document", Object.assign(new EventTarget(), { fullscreenElement: null }));
  vi.stubGlobal("ResizeObserver", Observer);
  vi.stubGlobal("MutationObserver", Observer);
  // The Field is rich text: no text box class it could be an instance of.
  vi.stubGlobal("HTMLInputElement", Observer);
  vi.stubGlobal("HTMLTextAreaElement", Observer);
  vi.stubGlobal("requestAnimationFrame", (fn: () => void) => setTimeout(fn, 16));
}

describe("MarksController", () => {
  let host: { [K in keyof MarksHost]: ReturnType<typeof vi.fn<MarksHost[K]>> };
  let controller: MarksController;

  beforeEach(async () => {
    stubPage();
    vi.useFakeTimers();
    host = {
      check: vi.fn<MarksHost["check"]>(async () => ({ lang: "en", marks: [teh] })),
      open: vi.fn<MarksHost["open"]>(),
      leave: vi.fn<MarksHost["leave"]>(),
      gone: vi.fn<MarksHost["gone"]>(),
      overOwnUi: vi.fn<MarksHost["overOwnUi"]>(() => false),
    };
    controller = new MarksController({} as ShadowRoot, host);
    controller.setEnabled(true);
    await vi.advanceTimersByTimeAsync(200);
  });
  afterEach(() => {
    controller.destroy();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("doesn't open a Mark again by hover once it's dismissed", async () => {
    // The pointer comes to rest on the Mark, and before it opens that way the caret goes into it.
    vi.mocked(hitTest).mockReturnValue(teh);
    window.dispatchEvent(Object.assign(new Event("pointermove"), { pointerType: "mouse", clientX: 5, clientY: 5 }));
    vi.mocked(caretOffset).mockReturnValue(1);
    document.dispatchEvent(new Event("selectionchange"));
    expect(host.open).toHaveBeenCalledTimes(1);
    // Esc dismisses it.
    controller.ignore(teh);
    await vi.advanceTimersByTimeAsync(500);
    expect(host.open).toHaveBeenCalledTimes(1);
  });
});
