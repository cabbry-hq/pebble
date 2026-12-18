import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { takeKeyboard } from "./composer-keys";

const native = vi.hoisted(() => ({
  focusIsland: vi.fn<() => Promise<void>>(),
  composerReady: vi.fn<() => Promise<string>>(),
  composeCancel: vi.fn<() => Promise<void>>(),
}));

vi.mock("~/native", () => native);
vi.mock("@/lib/keys", () => ({ isKde: false, isLinux: true, isMac: false }));

describe("takeKeyboard", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    for (const m of Object.values(native)) m.mockReset();
    native.focusIsland.mockResolvedValue();
    native.composerReady.mockResolvedValue("hi");
    native.composeCancel.mockResolvedValue();
    // The box never gets focus: it waits out its time.
    vi.stubGlobal("document", { hasFocus: () => false, activeElement: null });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("hands what was typed to the Composer", async () => {
    const typed = vi.fn<(text: string) => void>();
    const taken = takeKeyboard(typed, () => true);
    await vi.runAllTimersAsync();
    expect(await taken).toBe(true);
    expect(typed).toHaveBeenCalledWith("hi");
  });

  it("stops for a Composer that closed, and leaves what Rust keeps to the next one", async () => {
    let live = true;
    const typed = vi.fn<(text: string) => void>();
    const taken = takeKeyboard(typed, () => live);
    await vi.advanceTimersByTimeAsync(50);
    live = false;
    const calls = native.focusIsland.mock.calls.length;
    await vi.runAllTimersAsync();
    await taken;
    expect(native.focusIsland.mock.calls.length).toBe(calls);
    expect(native.composerReady).not.toHaveBeenCalled();
    expect(typed).not.toHaveBeenCalled();
  });

  it("doesn't cancel a newer Composer's capture when its own focus fails", async () => {
    native.focusIsland.mockRejectedValueOnce(new Error("no"));
    expect(
      await takeKeyboard(
        () => {},
        () => false,
      ),
    ).toBe(false);
    expect(native.composeCancel).not.toHaveBeenCalled();
  });

  it("lets the keys go to the app when focus fails for the open Composer", async () => {
    native.focusIsland.mockRejectedValueOnce(new Error("no"));
    expect(
      await takeKeyboard(
        () => {},
        () => true,
      ),
    ).toBe(false);
    expect(native.composeCancel).toHaveBeenCalled();
  });
});
