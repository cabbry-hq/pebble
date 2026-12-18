import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Mark } from "@/lib/marks/types";
import { boxText, markBoxes, type MarkBoxes, type NativeField } from "~/native";
import { checkBox } from "./box-lang";
import { createMarks } from "./marks";
import { createStore, DEFAULT_PREFS, type DesktopIslandState } from "./store";

vi.mock("@/lib/keys", () => ({ isLinux: false }));
vi.mock("@/lib/marks/layer", () => ({
  MarksLayer: class {
    show() {}
    setStyle() {}
    setActive() {}
    setHidden() {}
    setRegion() {}
    clear() {}
  },
}));
vi.mock("~/native", () => ({
  boxText: vi.fn<typeof boxText>(),
  markBoxes: vi.fn<typeof markBoxes>(),
  markCovers: async () => [],
}));
vi.mock("./box-lang", () => ({ checkBox: vi.fn<typeof checkBox>() }));
vi.mock("./prefs", () => ({ watchMarkRules: () => () => {} }));

const element = () => ({ style: {}, attachShadow: () => ({}) });
const field = (title: string, offset = 5): NativeField => ({
  app: "app",
  appName: "App",
  title,
  before: "",
  after: "",
  anchor: null,
  caret: null,
  offset,
  length: 7,
});
const teh = { kind: "spelling", start: 0, end: 3, text: "teh", candidates: ["the"] } as unknown as Mark;
const measured: MarkBoxes = {
  frame: { left: 0, top: 0, width: 200, height: 100 },
  boxes: [[{ left: 0, top: 0, width: 20, height: 18 }]],
  covers: [],
  more: false,
  view: 1,
};

describe("createMarks", () => {
  let marks: ReturnType<typeof createMarks>;
  let seq = 0;
  const onField = (f: NativeField) => marks.onField({ seq: ++seq, field: f });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("document", { createElement: element, body: { prepend() {} } });
    vi.mocked(boxText).mockReset();
    vi.mocked(markBoxes).mockReset().mockResolvedValue(measured);
    vi.mocked(checkBox)
      .mockReset()
      .mockResolvedValue({ lang: "en", marks: [teh] });
    const store = createStore({ prefs: DEFAULT_PREFS, covers: [] } as unknown as DesktopIslandState);
    marks = createMarks(
      store,
      () => {},
      () => {},
    );
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("gives a new box its own retries at a read that timed out", async () => {
    vi.mocked(boxText).mockRejectedValue(new Error("timed out"));
    onField(field("one"));
    await vi.advanceTimersByTimeAsync(5000);
    const inOne = vi.mocked(boxText).mock.calls.length;
    expect(inOne).toBeGreaterThan(1);
    onField(field("two"));
    await vi.advanceTimersByTimeAsync(5000);
    expect(vi.mocked(boxText).mock.calls.length - inOne).toBe(inOne);
  });
});
