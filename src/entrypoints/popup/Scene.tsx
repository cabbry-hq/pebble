import { cn } from "@/lib/utils";

/**
 * A blue tile with a word being typed and the Island under it, running off
 * the tile's right edge: a glimpse of Pebble at work, not a diagram of it.
 * With `reason`, Pebble is away: the Island steps back and the reason takes
 * its place.
 */
export function Scene({
  before,
  typed,
  words,
  reason,
}: {
  before?: string;
  typed: string;
  words: string[];
  reason?: string | null;
}) {
  const live = !reason;
  return (
    <div
      aria-hidden
      className="relative h-[106px] overflow-hidden rounded-[18px] bg-[linear-gradient(135deg,#3F7DE6,#1D3C96)] px-5 pt-[21px]"
    >
      <style>{SCENE_CSS}</style>
      {/* Light from the top-left, the way the pebble mark is lit. */}
      <span className="pointer-events-none absolute -top-20 -left-12 size-56 rounded-full bg-[radial-gradient(closest-side,rgb(255_255_255/0.2),transparent)]" />
      <p className="relative text-[15px] leading-5 whitespace-nowrap text-white">
        {before && <span>{before} </span>}
        <span className="relative">
          {typed}
          <span
            className={cn(
              "absolute inset-x-0 -bottom-[3px] h-0.5 rounded-full bg-white/60 transition-opacity duration-200",
              !live && "opacity-0",
            )}
          />
        </span>
        <span className="ml-px inline-block h-[17px] w-[1.5px] translate-y-[3px] bg-white" />
      </p>
      {/* The Island runs off the right edge, fading rather than cut. */}
      <div className="pebble-rise relative -mr-5 -mb-4 -ml-3 mt-[-6px] pt-4 pb-4 pl-3 [mask-image:linear-gradient(to_right,black_calc(100%-36px),transparent)]">
        <div
          className={cn(
            "flex h-10 w-max items-center gap-0.5 rounded-full bg-card p-0.5 text-foreground shadow-[0_10px_24px_-8px_rgb(8_20_63/0.55),0_1px_3px_rgb(8_20_63/0.25)]",
            "origin-top-left transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
            !live && "translate-y-1 scale-[0.97] opacity-0",
          )}
        >
          {words.map((word, i) => (
            <span
              key={word}
              className={cn(
                "flex h-9 items-baseline gap-1.5 rounded-full px-3 pt-[11px] leading-none whitespace-nowrap",
                i === 0 && "bg-foreground/[0.07] dark:bg-white/[0.1]",
              )}
            >
              <span
                className="text-[11px] text-muted-foreground/75 tabular-nums"
              >
                {i + 1}
              </span>
              <span className="text-[15px]">{word}</span>
            </span>
          ))}
        </div>
        <span
          className={cn(
            "absolute top-[26px] left-3 text-[13px] font-medium text-white/90 transition-opacity duration-200",
            live ? "opacity-0" : "opacity-100",
          )}
        >
          {reason}
        </span>
      </div>
    </div>
  );
}

// Transform and opacity only. The rise is on a wrapper so the on/off
// transition inside it isn't overridden by the finished animation.
const SCENE_CSS = `
.pebble-rise { transform-origin: 0 0; animation: pebble-rise .5s cubic-bezier(.23,1,.32,1) .08s both; }
@keyframes pebble-rise { from { opacity: 0; transform: translateY(5px) scale(.97); } }
@media (prefers-reduced-motion: reduce) { .pebble-rise { animation: none; } }
`;
