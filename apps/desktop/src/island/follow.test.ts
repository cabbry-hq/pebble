import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createFollow, type Drawn } from "./follow";
import { agreed, type Shift } from "./placing";

vi.mock("@/lib/keys", () => ({ isLinux: false }));
vi.mock("~/native", () => ({ markMoved: vi.fn<() => Promise<null>>() }));

/** A stand-in for the Marks view: where they're drawn, and every move it was told. */
function drawnAt(start: Shift = { dx: 0, dy: 0 }) {
  let shift = start;
  const calls: { dy: number; shown: boolean }[] = [];
  const drawn: Drawn = {
    shift: () => shift,
    follow(to, shown) {
      shift = to;
      calls.push({ dy: to.dy, shown });
    },
  };
  return { drawn, calls };
}

describe("createFollow", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("hides the Marks while the text scrolls and shows them where it stopped, then places them", async () => {
    // The text scrolls 10 px a probe for five probes, then stops.
    let dy = 0;
    const probe = vi.fn<() => Promise<Shift>>(async () => ({ dx: 0, dy: (dy = Math.min(dy + 10, 50)) }));
    const { drawn, calls } = drawnAt();
    const lost = vi.fn<() => void>();
    const still = vi.fn<() => void>();
    const follow = createFollow(probe, drawn, lost, still);
    follow.wake();
    await vi.advanceTimersByTimeAsync(120);
    // Hidden at once, kept hidden at each place on the way, shown only where it stopped.
    expect(calls.slice(0, 6)).toEqual([
      { dy: 0, shown: false },
      { dy: 10, shown: false },
      { dy: 20, shown: false },
      { dy: 30, shown: false },
      { dy: 40, shown: false },
      { dy: 50, shown: false },
    ]);
    expect(calls.slice(6).every((c) => c.dy === 50 && c.shown)).toBe(true);
    expect(calls.length).toBeGreaterThan(6);
    expect(still).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(200);
    expect(still).toHaveBeenCalledTimes(1);
    expect(lost).not.toHaveBeenCalled();
  });

  it("shows the Marks again at the first answer when the text didn't move", async () => {
    const { drawn, calls } = drawnAt({ dx: 0, dy: -20 });
    const follow = createFollow(
      async () => ({ dx: 0, dy: -20 }),
      drawn,
      () => {},
      () => {},
    );
    follow.wake();
    await vi.advanceTimersByTimeAsync(5);
    expect(calls).toEqual([
      { dy: -20, shown: false },
      { dy: -20, shown: true },
    ]);
  });

  it("keeps following while the text is still said to move, though it hasn't yet", async () => {
    const still = vi.fn<() => void>();
    const follow = createFollow(
      async () => ({ dx: 0, dy: 0 }),
      drawnAt().drawn,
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
    const follow = createFollow(probe, drawnAt().drawn, lost, () => {});
    follow.wake();
    await vi.advanceTimersByTimeAsync(100);
    expect(lost).toHaveBeenCalledTimes(1);
    expect(probe).toHaveBeenCalledTimes(1);
  });

  it("stops at once when let go", async () => {
    const probe = vi.fn<() => Promise<Shift>>(async () => ({ dx: 0, dy: 5 }));
    const still = vi.fn<() => void>();
    const follow = createFollow(probe, drawnAt().drawn, () => {}, still);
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
