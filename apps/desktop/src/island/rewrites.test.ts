import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IslandState } from "@/components/island/state";
import type { RewriteEvent, RewriteRequest } from "@/lib/messages";
import type { NativeField, NativeTarget } from "~/native";
import { createRewrites, type Rewrites } from "./rewrites";
import { createStore, DEFAULT_PREFS, type IslandStore } from "./store";

const mocks = vi.hoisted(() => ({
  /** composeStart and composeCancel, in the order they were called. */
  capture: [] as string[],
  /** Keyboard hand-backs and Island states, in the order the Rust side would hear of them. */
  order: [] as string[],
  captureTarget: vi.fn<(limit: number) => Promise<NativeTarget | null>>(),
  takeKeyboard: vi.fn<(typed: (text: string) => void, live: () => boolean) => Promise<boolean>>(),
  writeBack: vi.fn<(t: NativeTarget, rewrite: string, how: string) => Promise<string | null>>(),
  request: vi.fn<(type: string, payload: unknown) => Promise<unknown>>(),
  rewrite: vi.fn<(req: RewriteRequest, cb: (event: RewriteEvent) => void) => () => void>(),
}));

vi.mock("~/native", () => ({
  captureTarget: mocks.captureTarget,
  composeStart: async () => void mocks.capture.push("start"),
  composeCancel: async () => void mocks.capture.push("cancel"),
  releaseIsland: async () => void mocks.order.push("release"),
}));
vi.mock("./composer-keys", () => ({ NO_KEYBOARD: "No keyboard", takeKeyboard: mocks.takeKeyboard }));
vi.mock("./write-back", () => ({ writeBack: mocks.writeBack }));
vi.mock("./prefs", () => ({ homeStyle: () => undefined }));
vi.mock("@/lib/messages", () => ({ MAX_TARGET_CHARS: 8000, request: mocks.request }));
vi.mock("@/lib/host", () => ({ host: () => ({ rewrite: mocks.rewrite }) }));
vi.mock("@/lib/storage", () => ({ MAX_INSTRUCTION_HISTORY: 20, instructionHistory: { setValue: async () => {} } }));
vi.mock("@/components/island/session/charge", () => ({ ALT_SETTLE_MS: 100 }));
vi.mock("@/components/island/session/text", () => ({ TOO_LONG: () => "Too long" }));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

const field: NativeField = {
  app: "notepad.exe",
  appName: "Notepad",
  title: "Notes",
  before: "hello",
  after: "",
  anchor: null,
  caret: null,
  offset: 5,
  length: 5,
};
const target = (text: string, id = 1): NativeTarget => ({ id, text, whole: true, beforeCaret: "" });

describe("createRewrites", () => {
  let store: IslandStore;
  let rewrites: Rewrites;
  let message: ReturnType<typeof vi.fn<(text: string, tone: "error" | "info") => void>>;
  const state = (): IslandState => store.get().state;

  beforeEach(() => {
    vi.useFakeTimers();
    mocks.capture.length = 0;
    mocks.order.length = 0;
    for (const m of [mocks.captureTarget, mocks.takeKeyboard, mocks.writeBack, mocks.request, mocks.rewrite])
      m.mockReset();
    mocks.takeKeyboard.mockResolvedValue(true);
    store = createStore({
      state: { kind: "hidden" },
      anchor: null,
      anchorTick: 0,
      covers: [],
      preferAbove: false,
      prefs: DEFAULT_PREFS,
      styles: [],
      styleId: undefined,
      history: [],
    });
    // As the session has them: a hide resets the Rewrites, a note goes on the Island.
    message = vi.fn<(text: string, tone: "error" | "info") => void>((text, tone) =>
      store.set({ state: { kind: "message", text, tone } }),
    );
    rewrites = createRewrites({
      store,
      field: () => field,
      anchorAtCaret: () => {},
      hide: () => {
        rewrites.reset();
        store.set({ state: { kind: "hidden" } });
      },
      message,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Tap the Charge key over a box whose target is read when `read` settles. */
  async function tap(read: Promise<NativeTarget | null>) {
    mocks.captureTarget.mockReturnValueOnce(read);
    rewrites.onCharge("down");
    rewrites.onCharge("up");
    await flush();
  }

  /** Hold the Charge key until Rewrites for `text` are on show. */
  async function charged(text = "hello") {
    mocks.captureTarget.mockResolvedValueOnce(target(text));
    mocks.request.mockResolvedValueOnce({ ready: true });
    let onEvent: ((event: RewriteEvent) => void) | undefined;
    mocks.rewrite.mockImplementationOnce((_req, cb) => {
      onEvent = cb;
      return () => {};
    });
    rewrites.onCharge("down");
    await vi.advanceTimersByTimeAsync(DEFAULT_PREFS.chargeMs);
    await flush();
    onEvent!({ type: "done", rewrites: ["Hi", "Hey"] });
    expect(state().kind).toBe("rewrites");
  }

  describe("a Rewrite applied while a newer Composer opens (R1)", () => {
    it("leaves the Composer alone when the write-back's note comes", async () => {
      await charged();
      const write = deferred<string | null>();
      mocks.writeBack.mockReturnValueOnce(write.promise);
      const applied = rewrites.apply(0);
      expect(state().kind).toBe("hidden");
      await tap(Promise.resolve(target("", 2)));
      expect(state().kind).toBe("composer");
      write.resolve("Copied to the clipboard");
      await applied;
      expect(message).not.toHaveBeenCalled();
      expect(state().kind).toBe("composer");
      // The new Composer still has its target: its Instruction goes out.
      mocks.request.mockReturnValueOnce(new Promise(() => {}));
      rewrites.submitInstruction("a haiku");
      expect(state().kind).toBe("generating");
    });

    it("leaves the Composer alone when the write-back fails", async () => {
      await charged();
      const write = deferred<string | null>();
      mocks.writeBack.mockReturnValueOnce(write.promise);
      const applied = rewrites.apply(0);
      await tap(Promise.resolve(target("", 2)));
      write.reject(new Error("The app went away"));
      expect(await applied).toBe(false);
      expect(message).not.toHaveBeenCalled();
      expect(state().kind).toBe("composer");
    });

    it("still says what happened when nothing took over", async () => {
      await charged();
      mocks.writeBack.mockResolvedValueOnce("Copied to the clipboard");
      expect(await rewrites.apply(0)).toBe(true);
      expect(message).toHaveBeenCalledWith("Copied to the clipboard", "info");
    });
  });

  describe("a refining Composer closed", () => {
    it("gives the keyboard back before the Rewrites show again, so their keys are asked for after", async () => {
      await charged();
      expect(rewrites.refine("a")).toBe(true);
      store.subscribe(() => mocks.order.push(state().kind));
      rewrites.cancelComposer();
      expect(mocks.order).toEqual(["release", "rewrites"]);
    });
  });

  describe("a Composer's keyboard failing after a newer one opened (R2)", () => {
    it("doesn't close the newer Composer", async () => {
      const keys = deferred<boolean>();
      mocks.takeKeyboard.mockReturnValueOnce(keys.promise);
      await tap(Promise.resolve(target("")));
      expect(state().kind).toBe("composer");
      rewrites.cancelComposer();
      expect(state().kind).toBe("hidden");
      await tap(Promise.resolve(target("", 2)));
      expect(state().kind).toBe("composer");
      keys.resolve(false);
      await flush();
      expect(message).not.toHaveBeenCalled();
      expect(state().kind).toBe("composer");
      // The newer Composer still has the keyboard: losing focus closes it.
      rewrites.blurred(rewrites.composerRun());
      expect(state().kind).toBe("hidden");
    });

    it("tells the takeKeyboard of a closed Composer it's no longer wanted", async () => {
      await tap(Promise.resolve(target("")));
      const live = mocks.takeKeyboard.mock.calls[0][1];
      expect(live()).toBe(true);
      rewrites.cancelComposer();
      expect(live()).toBe(false);
    });
  });

  describe("a tapped Charge cancelled before its target is read (R3)", () => {
    it("doesn't cancel a newer Charge's capture", async () => {
      const first = deferred<NativeTarget | null>();
      await tap(first.promise);
      rewrites.onCharge("cancel");
      const second = deferred<NativeTarget | null>();
      await tap(second.promise);
      first.resolve(target("one"));
      await flush();
      // The keys typed since the second tap still wait for its Composer.
      expect(mocks.capture.at(-1)).toBe("start");
      second.resolve(target("", 2));
      await flush();
      expect(state().kind).toBe("composer");
      expect(mocks.capture.at(-1)).toBe("start");
    });

    it("lets the keys typed after a cancelled tap go to the app", async () => {
      await tap(new Promise(() => {}));
      expect(mocks.capture).toEqual(["start"]);
      rewrites.onCharge("cancel");
      expect(mocks.capture).toEqual(["start", "cancel"]);
    });

    it("lets them go when the Island hides too", async () => {
      await tap(new Promise(() => {}));
      rewrites.reset();
      expect(mocks.capture).toEqual(["start", "cancel"]);
    });

    it("lets the keys go when a tap's slow read finds nothing after the fill began", async () => {
      const read = deferred<NativeTarget | null>();
      mocks.captureTarget.mockReturnValueOnce(read.promise);
      rewrites.onCharge("down");
      // The settle passes, so the fill waits on the read too, then the key comes up.
      await vi.advanceTimersByTimeAsync(150);
      rewrites.onCharge("up");
      read.resolve(null);
      await flush();
      expect(mocks.capture).toEqual(["start", "cancel"]);
    });

    it("goes straight to the Composer when a tap's slow read comes after the fill began", async () => {
      const read = deferred<NativeTarget | null>();
      mocks.captureTarget.mockReturnValueOnce(read.promise);
      rewrites.onCharge("down");
      await vi.advanceTimersByTimeAsync(150);
      rewrites.onCharge("up");
      const seen: string[] = [];
      store.subscribe(() => seen.push(state().kind));
      read.resolve(target("hello"));
      await flush();
      expect(seen).not.toContain("charging");
      expect(state().kind).toBe("composer");
    });

    it("doesn't touch the capture for a held Charge cancelled", async () => {
      mocks.captureTarget.mockReturnValueOnce(new Promise(() => {}));
      rewrites.onCharge("down");
      rewrites.onCharge("cancel");
      expect(mocks.capture).toEqual([]);
    });
  });

  describe("an ai:status error after the Island moved on (R4)", () => {
    it("doesn't show once the Island hid", async () => {
      const status = deferred<{ ready: boolean }>();
      mocks.captureTarget.mockResolvedValueOnce(target("hello"));
      mocks.request.mockReturnValueOnce(status.promise);
      rewrites.onCharge("down");
      await vi.advanceTimersByTimeAsync(DEFAULT_PREFS.chargeMs);
      expect(state().kind).toBe("generating");
      rewrites.reset();
      store.set({ state: { kind: "hidden" } });
      status.reject(new Error("offline"));
      await flush();
      expect(message).not.toHaveBeenCalled();
      expect(state().kind).toBe("hidden");
    });

    it("shows while the Rewrites are still on their way", async () => {
      mocks.captureTarget.mockResolvedValueOnce(target("hello"));
      mocks.request.mockRejectedValueOnce(new Error("offline"));
      rewrites.onCharge("down");
      await vi.advanceTimersByTimeAsync(DEFAULT_PREFS.chargeMs);
      await flush();
      expect(message).toHaveBeenCalledWith("offline", "error");
    });
  });
});
