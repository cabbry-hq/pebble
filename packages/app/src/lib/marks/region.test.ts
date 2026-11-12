import { describe, expect, it } from "vitest";
import { type Box, clipPath, subtract } from "./region";

const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });
const area = (boxes: Box[]) => boxes.reduce((sum, b) => sum + b.width * b.height, 0);
const inside = (boxes: Box[], x: number, y: number) =>
  boxes.some((b) => x >= b.left && x < b.left + b.width && y >= b.top && y < b.top + b.height);

describe("subtract", () => {
  const frame = box(0, 0, 100, 50);

  it("keeps the frame when nothing covers it", () => {
    expect(subtract(frame, [box(200, 0, 10, 10)])).toEqual([frame]);
  });

  it("leaves nothing under a window over all of it", () => {
    expect(subtract(frame, [box(-10, -10, 200, 200)])).toEqual([]);
  });

  it("cuts a hole out of the middle", () => {
    const left = subtract(frame, [box(40, 10, 20, 20)]);
    expect(area(left)).toBe(100 * 50 - 20 * 20);
    expect(inside(left, 50, 20)).toBe(false);
    expect(inside(left, 10, 20)).toBe(true);
    expect(inside(left, 50, 40)).toBe(true);
  });

  it("counts two overlapping windows' shared part once", () => {
    const left = subtract(frame, [box(0, 0, 60, 50), box(40, 0, 30, 50)]);
    expect(area(left)).toBe(30 * 50);
    expect(inside(left, 65, 25)).toBe(false);
    expect(inside(left, 75, 25)).toBe(true);
  });

  it("leaves pieces that don't overlap", () => {
    const left = subtract(frame, [box(10, 10, 10, 10), box(50, 5, 30, 30)]);
    expect(area(left)).toBe(100 * 50 - 100 - 900);
  });
});

describe("clipPath", () => {
  it("draws each piece as its own square", () => {
    expect(clipPath([box(1, 2, 3, 4)])).toBe('path("M1 2h3v4h-3Z")');
  });

  it("shows nothing for no region", () => {
    expect(clipPath([])).toBe("inset(50%)");
  });
});
