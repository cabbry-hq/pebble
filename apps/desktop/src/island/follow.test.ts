import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFollow } from "./follow";
import { agreed, type Shift } from "./placing";

vi.mock("@/lib/keys", () => ({ isLinux: false }));
vi.mock("~/native", () => ({ markMoved: vi.fn<() => Promise<null>>() }));

describe("createFollow", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("hides the Marks at once and keeps them hidden while the text scrolls, then places them where it stopped", async () => {
    // The text scrolls 10 px a probe for five probes, then stops.
    let dy = 0;
    const probe = vi.fn<() => Promise<Shift>>(async () => ({ dx: 0, dy: (dy = Math.min(dy + 10, 50)) }));
    const hide = vi.fn<() => void>();
    const still = vi.fn<() => void>();
    const follow = createFollow(probe, hide, still);
    follow.wake();
    expect(hide).toHaveBeenCalledTimes(1);
    // Five probes 50 ms apart move it (the last at 200 ms); it holds still 200 ms more before it counts as stopped.
    await vi.advanceTimersByTimeAsync(350);
    expect(still).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(still).toHaveBeenCalledTimes(1);
  });

  it("waits a while after a turn of the wheel that moved nothing", async () => {
    const still = vi.fn<() => void>();
    const follow = createFollow(
      async () => ({ dx: 0, dy: -20 }),
      () => {},
      still,
    );
    follow.wake();
    await vi.advanceTimersByTimeAsync(150);
    expect(still).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(still).toHaveBeenCalledTimes(1);
  });

  it("keeps the Marks hidden while the text is still said to move, though the answers agree", async () => {
    const still = vi.fn<() => void>();
    const hide = vi.fn<() => void>();
    const follow = createFollow(async () => ({ dx: 0, dy: 0 }), hide, still);
    follow.wake();
    for (let t = 0; t < 5; t++) {
      await vi.advanceTimersByTimeAsync(100);
      follow.wake();
    }
    expect(still).not.toHaveBeenCalled();
    expect(hide).toHaveBeenCalledTimes(6);
    await vi.advanceTimersByTimeAsync(300);
    expect(still).toHaveBeenCalledTimes(1);
  });

  it("doesn't count an answer to a question asked before the text was last said to move", async () => {
    // Each answer takes 300 ms, and the text is said to move while the first is on its way.
    const probe = vi.fn<() => Promise<Shift>>(() => new Promise((r) => setTimeout(() => r({ dx: 0, dy: 0 }), 300)));
    const still = vi.fn<() => void>();
    const follow = createFollow(probe, () => {}, still);
    follow.wake();
    await vi.advanceTimersByTimeAsync(100);
    follow.wake();
    // The first answer (asked before) and the second (the first asked since) say nothing has settled.
    await vi.advanceTimersByTimeAsync(600);
    expect(still).not.toHaveBeenCalled();
    // The third agrees with the second, 350 ms on.
    await vi.advanceTimersByTimeAsync(400);
    expect(still).toHaveBeenCalledTimes(1);
  });

  it("counts answers that can't tell as agreeing, and places the Marks once they have a while", async () => {
    const probe = vi.fn<() => Promise<Shift | null>>(async () => null);
    const still = vi.fn<() => void>();
    const follow = createFollow(probe, () => {}, still);
    follow.wake();
    await vi.advanceTimersByTimeAsync(150);
    expect(still).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(150);
    expect(still).toHaveBeenCalledTimes(1);
  });

  it("starts agreeing anew after each time the text is said to move, even between answers", async () => {
    const still = vi.fn<() => void>();
    // Each answer takes 10 ms; the text is said to move while the loop waits between them.
    const probe = vi.fn<() => Promise<Shift>>(() => new Promise((r) => setTimeout(() => r({ dx: 0, dy: 0 }), 10)));
    const follow = createFollow(probe, () => {}, still);
    follow.wake();
    await vi.advanceTimersByTimeAsync(190);
    // 190 ms of agreeing answers, then a move: what agreed before counts for nothing.
    follow.wake();
    await vi.advanceTimersByTimeAsync(200);
    expect(still).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(150);
    expect(still).toHaveBeenCalledTimes(1);
  });

  it("stops at once when let go", async () => {
    const probe = vi.fn<() => Promise<Shift>>(async () => ({ dx: 0, dy: 5 }));
    const still = vi.fn<() => void>();
    const follow = createFollow(probe, () => {}, still);
    follow.wake();
    await vi.advanceTimersByTimeAsync(20);
    follow.stop();
    const calls = probe.mock.calls.length;
    await vi.advanceTimersByTimeAsync(500);
    expect(probe.mock.calls.length).toBe(calls);
    expect(still).not.toHaveBeenCalled();
  });
});

describe("agreed", () => {
  it("takes the shift most Marks moved by, to a pixel", () => {
    expect(
      agreed([
        { dx: 0, dy: -40 },
        { dx: 0, dy: -40.5 },
        { dx: 0, dy: 12 },
      ]),
    ).toEqual({ dx: 0, dy: -40 });
  });

  it("can't tell when they moved apart", () => {
    expect(
      agreed([
        { dx: 0, dy: -40 },
        { dx: 0, dy: 12 },
      ]),
    ).toBeNull();
    expect(agreed([])).toBeNull();
  });
});
