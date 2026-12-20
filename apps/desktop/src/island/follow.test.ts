import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFollow } from "./follow";
import { agreed, type Shift } from "./placing";

vi.mock("@/lib/keys", () => ({ isLinux: false }));
vi.mock("~/native", () => ({ markMoved: vi.fn<() => Promise<null>>() }));

describe("createFollow", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("moves the Marks with the text while it scrolls, then places them once it holds still", async () => {
    // The text scrolls 10 px a probe for five probes, then stops.
    let dy = 0;
    const probe = vi.fn<() => Promise<Shift>>(async () => ({ dx: 0, dy: (dy = Math.min(dy + 10, 50)) }));
    const moved = vi.fn<(shift: Shift) => void>();
    const lost = vi.fn<() => void>();
    const still = vi.fn<() => void>();
    const follow = createFollow(probe, moved, lost, still);
    follow.wake();
    await vi.advanceTimersByTimeAsync(100);
    expect(moved.mock.calls.map(([s]) => s.dy)).toEqual([10, 20, 30, 40, 50]);
    expect(still).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(still).toHaveBeenCalledTimes(1);
    expect(lost).not.toHaveBeenCalled();
  });

  it("keeps following while the text is still said to move, though it hasn't yet", async () => {
    const still = vi.fn<() => void>();
    const follow = createFollow(
      async () => ({ dx: 0, dy: 0 }),
      () => {},
      () => {},
      still,
    );
    follow.wake();
    for (let t = 0; t < 5; t++) {
      await vi.advanceTimersByTimeAsync(100);
      follow.wake();
    }
    expect(still).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(still).toHaveBeenCalledTimes(1);
  });

  it("hides the Marks when where they went can't be told, and stops", async () => {
    const probe = vi.fn<() => Promise<Shift | null>>(async () => null);
    const lost = vi.fn<() => void>();
    const follow = createFollow(
      probe,
      () => {},
      lost,
      () => {},
    );
    follow.wake();
    await vi.advanceTimersByTimeAsync(100);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("stops at once when let go", async () => {
    const probe = vi.fn<() => Promise<Shift>>(async () => ({ dx: 0, dy: 5 }));
    const still = vi.fn<() => void>();
    const follow = createFollow(
      probe,
      () => {},
      () => {},
      still,
    );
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
