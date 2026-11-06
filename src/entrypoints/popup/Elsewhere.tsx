import { browser } from "#imports";
import { IconArrowUpRight, IconRefresh } from "@tabler/icons-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import type { Place } from "@/lib/here";

type Away = Exclude<Place, { kind: "site" } | { kind: "file" }>;

const COPY: Record<Away["kind"], { title: string; body: string }> = {
  browser: {
    title: "Pebble can’t help on this page",
    body: "The browser keeps its own pages, like this one, closed to extensions. On any website, Pebble is there when you type.",
  },
  store: {
    title: "Pebble can’t help on the Web Store",
    body: "The browser keeps its extension store closed to extensions. Pebble works on every other site.",
  },
  "file-blocked": {
    title: "Pebble needs your OK for files",
    body: "To help in files opened from your computer, turn on “Allow access to file URLs” in Pebble’s details.",
  },
  "sits-out": {
    title: "Pebble sits this one out",
    body: "This editor keeps its text where extensions can’t read it, so Pebble stays out of its way.",
  },
  reload: {
    title: "Reload to use Pebble here",
    body: "This tab was open before Pebble started, so Pebble isn’t in it yet.",
  },
};

/** The popup on a page Pebble can't (or can't yet) work in: why, and the way out if there is one. */
export function Elsewhere({ place }: { place: Away }) {
  const { title, body } = COPY[place.kind];
  return (
    <section className="flex flex-col gap-3" aria-labelledby="elsewhere-title">
      <Scene ready={place.kind === "reload"} />
      <div className="flex flex-col gap-1 px-0.5">
        <h2 id="elsewhere-title" className="text-[15px] font-semibold tracking-[-0.01em] text-balance">
          {title}
        </h2>
        <p className="text-[13px] leading-[1.45] text-pretty text-muted-foreground">{body}</p>
      </div>
      {place.kind === "reload" && (
        <Button
          className="self-start"
          onClick={() => {
            void browser.tabs.reload(place.tabId);
            window.close();
          }}
        >
          <IconRefresh data-icon="inline-start" stroke={2} />
          Reload page
        </Button>
      )}
      {place.kind === "file-blocked" && (
        <Button
          variant="outline"
          className="self-start"
          onClick={() => {
            void browser.tabs.create({ url: `chrome://extensions/?id=${browser.runtime.id}` });
            window.close();
          }}
        >
          Open Pebble’s details
          <IconArrowUpRight data-icon="inline-end" stroke={2} />
        </Button>
      )}
    </section>
  );
}

/**
 * The pebble from the icon. Where Pebble works it floats, like the Island over
 * a field. Here it settles onto the ground and rests, unless the page only
 * needs a reload: then it hovers, ready.
 */
function Scene({ ready }: { ready: boolean }) {
  const id = useId();
  const pose = ready ? "pebble-hover" : "pebble-land";
  return (
    <div
      aria-hidden
      className="relative flex h-[124px] items-center justify-center overflow-hidden rounded-[18px] bg-[linear-gradient(135deg,#4F8DF0,#1D3C96)]"
    >
      <style>{SCENE_CSS}</style>
      <svg viewBox="22 30 84 74" className="w-[104px]" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <linearGradient id={`${id}p`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#FFFFFF" />
            <stop offset="1" stopColor="#EEF4F9" />
          </linearGradient>
          <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="#1D3C96" stopOpacity="0" />
            <stop offset=".5" stopColor="#1D3C96" stopOpacity=".2" />
            <stop offset="1" stopColor="#1D3C96" stopOpacity="0" />
          </linearGradient>
          <clipPath id={`${id}c`}>
            <rect x="32" y="40" width="64" height="44" rx="22" />
          </clipPath>
          <filter id={`${id}s`} x="-50%" y="-50%" width="200%" height="200%">
            <feGaussianBlur stdDeviation="3.2" />
          </filter>
        </defs>
        <ellipse
          className={`${pose}-shadow`}
          cx="64"
          cy="94"
          rx="27"
          ry="4"
          fill="#08143F"
          fillOpacity=".42"
          filter={`url(#${id}s)`}
        />
        <g className={pose}>
          <g transform="rotate(-10 64 62)">
            <rect x="32" y="40" width="64" height="44" rx="22" fill={`url(#${id}p)`} />
            <g clipPath={`url(#${id}c)`}>
              <rect x="40" y="30" width="22" height="64" fill={`url(#${id}b)`} transform="rotate(20 51 62)" />
            </g>
          </g>
        </g>
      </svg>
    </div>
  );
}

// Transform and opacity only. Landing plays once; hovering loops slowly.
const SCENE_CSS = `
.pebble-land, .pebble-hover, .pebble-land-shadow, .pebble-hover-shadow { transform-box: fill-box; transform-origin: center; }
.pebble-land { transform: translateY(11px) rotate(7deg); animation: pebble-land .8s cubic-bezier(.23,1,.32,1) both; }
.pebble-land-shadow { transform: scale(.82, .7); animation: pebble-land-shadow .8s cubic-bezier(.23,1,.32,1) both; }
@keyframes pebble-land { from { transform: translateY(-3px) rotate(0deg); } }
@keyframes pebble-land-shadow { from { transform: scale(1); opacity: .6; } }
.pebble-hover { animation: pebble-hover 3.2s ease-in-out infinite alternate; }
.pebble-hover-shadow { opacity: .7; animation: pebble-hover-shadow 3.2s ease-in-out infinite alternate; }
@keyframes pebble-hover { from { transform: translateY(-5px); } to { transform: translateY(0); } }
@keyframes pebble-hover-shadow { from { transform: scaleX(.86); opacity: .55; } to { transform: scaleX(1); opacity: .8; } }
@media (prefers-reduced-motion: reduce) {
  .pebble-land, .pebble-land-shadow, .pebble-hover, .pebble-hover-shadow { animation: none; }
}
`;
