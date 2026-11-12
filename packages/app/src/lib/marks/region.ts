/** A rectangle in viewport pixels. */
export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Thinner than this, a piece left beside a cover isn't worth drawing in. */
const SLIVER = 0.5;

/**
 * What of `from` no rectangle in `cuts` covers, as rectangles that don't
 * overlap: each cut splits every piece it touches into up to four (above,
 * below, then left and right of it in between).
 */
export function subtract(from: Box, cuts: Box[]): Box[] {
  let pieces = [from];
  for (const cut of cuts) {
    const cr = cut.left + cut.width;
    const cb = cut.top + cut.height;
    pieces = pieces.flatMap((p) => {
      const pr = p.left + p.width;
      const pb = p.top + p.height;
      if (cut.left >= pr || cr <= p.left || cut.top >= pb || cb <= p.top) return [p];
      const top = Math.max(p.top, cut.top);
      const bottom = Math.min(pb, cb);
      const out: Box[] = [
        { left: p.left, top: p.top, width: p.width, height: top - p.top },
        { left: p.left, top: bottom, width: p.width, height: pb - bottom },
        { left: p.left, top, width: cut.left - p.left, height: bottom - top },
        { left: cr, top, width: pr - cr, height: bottom - top },
      ];
      return out.filter((b) => b.width > SLIVER && b.height > SLIVER);
    });
  }
  return pieces;
}

/** A CSS `clip-path` showing only `region`, whose rectangles don't overlap. */
export function clipPath(region: Box[]): string {
  if (!region.length) return "inset(50%)";
  const d = region.map((b) => `M${b.left} ${b.top}h${b.width}v${b.height}h${-b.width}Z`).join("");
  return `path("${d}")`;
}
