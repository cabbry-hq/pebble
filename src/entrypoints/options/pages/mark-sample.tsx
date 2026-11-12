import type { CSSProperties } from "react";
import type { MarkStyle } from "@/lib/storage";

export const MARK_STYLE_LABELS: Record<MarkStyle, string> = {
  line: "Solid line",
  wavy: "Wavy line",
  dots: "Dotted line",
  tint: "Tinted word",
};

const INK = "rgb(229 72 77 / 0.85)";
const WAVE = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='6' height='4'%3E%3Cpath d='M0 3 Q1.5 0 3 3 T6 3' fill='none' stroke='black' stroke-width='1.3'/%3E%3C/svg%3E")`;

/** The bar under the sample word, drawn as the page's Marks draw it (src/lib/marks/layer.ts). */
const BAR: Record<MarkStyle, CSSProperties> = {
  line: { bottom: -1, height: 2, borderRadius: 1, background: INK },
  wavy: { bottom: -3, height: 4, background: INK, mask: `${WAVE} 0 0 / 6px 4px repeat-x` },
  dots: {
    bottom: -2,
    height: 3,
    background: `radial-gradient(circle at 1.5px 1.5px, ${INK} 1.2px, transparent 1.5px) 0 0 / 5px 3px repeat-x`,
  },
  tint: { bottom: 0, height: 2, background: INK, opacity: 0.6, borderRadius: "0 0 3px 3px" },
};

/** A misspelled word, underlined the way `style` draws Marks. */
export function MarkSample({ style }: { style: MarkStyle }) {
  return (
    <span
      aria-hidden
      className="relative inline-block rounded-[3px] leading-5"
      style={style === "tint" ? { background: "rgb(229 72 77 / 0.11)" } : undefined}
    >
      recieve
      <span className="absolute inset-x-0" style={BAR[style]} />
    </span>
  );
}
