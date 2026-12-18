import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IslandState } from "../state";
import { islandActions } from "./actions";
import type { IslandSession } from "./session";

const mocks = vi.hoisted(() => ({
  request: vi.fn<(type: string, payload: unknown) => Promise<unknown>>(),
  hide: vi.fn<(s: unknown) => void>(),
}));

type Fake = { state: IslandState };

vi.mock("@/lib/messages", () => ({ request: mocks.request }));
vi.mock("@/lib/sites", () => ({ pageHost: () => null }));
vi.mock("@/lib/storage", () => ({ MAX_INSTRUCTION_HISTORY: 20, instructionHistory: { setValue: async () => {} } }));
vi.mock("../tips", () => ({ tipSignal: () => {} }));
vi.mock("./apply-rewrite", () => ({ applyRewrite: async () => true }));
vi.mock("./requests", () => ({ openComposer: () => {}, startRequest: async () => {} }));
vi.mock("./text", () => ({ pageContext: () => undefined }));
vi.mock("./session", () => ({
  chooseStyle: () => {},
  forgetLearnable: () => {},
  hide: (s: Fake) => {
    mocks.hide(s);
    s.state = { kind: "hidden" };
  },
  islandState: (s: Fake) => s.state,
  reanchor: () => {},
  restingHighlight: () => -1,
  restoreFocus: () => {},
  setState: (s: Fake, next: IslandState) => void (s.state = next),
}));

describe("learn: the hide after a word is learned (R6)", () => {
  let s: Fake;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    mocks.request.mockResolvedValue(undefined);
    mocks.hide.mockClear();
    s = { state: { kind: "learn", word: "teh", learned: false } };
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  async function learn() {
    islandActions(s as unknown as IslandSession).learn();
    await vi.advanceTimersByTimeAsync(0);
    expect(s.state).toEqual({ kind: "learn", word: "teh", learned: true });
  }

  it("hides the word it learned", async () => {
    await learn();
    await vi.advanceTimersByTimeAsync(900);
    expect(mocks.hide).toHaveBeenCalled();
  });

  it("leaves a newer prompt for another word up", async () => {
    await learn();
    s.state = { kind: "learn", word: "recieve", learned: false };
    await vi.advanceTimersByTimeAsync(900);
    expect(mocks.hide).not.toHaveBeenCalled();
    expect(s.state).toEqual({ kind: "learn", word: "recieve", learned: false });
  });

  it("leaves a newer prompt for the same word up", async () => {
    await learn();
    s.state = { kind: "learn", word: "teh", learned: false };
    await vi.advanceTimersByTimeAsync(900);
    expect(mocks.hide).not.toHaveBeenCalled();
  });
});
