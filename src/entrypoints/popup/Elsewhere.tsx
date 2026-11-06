import { browser } from "#imports";
import { IconArrowUpRight, IconRefresh } from "@tabler/icons-react";
import { Button } from "@/components/ui/button";
import type { Place } from "@/lib/here";
import { cn } from "@/lib/utils";

type Away = Exclude<Place, { kind: "site" } | { kind: "file" }>;

/**
 * Each screen's picture is the Island itself, on a word typed for the
 * situation: the misspelling, and the Candidates Pebble would offer for it.
 */
const COPY: Record<Away["kind"], { title: string; body: string; typed: string; words: string[] }> = {
  browser: {
    typed: "restriced",
    words: ["restricted", "reserved", "protected", "private"],
    title: "Pebble can’t help on this page",
    body: "The browser keeps its own pages, like this one, closed to extensions. On any website, Pebble is there when you type.",
  },
  store: {
    typed: "protectd",
    words: ["protected", "projected", "protects", "restricted"],
    title: "Pebble can’t help on the Web Store",
    body: "The browser keeps its extension store closed to extensions. Pebble works on every other site.",
  },
  "file-blocked": {
    typed: "permision",
    words: ["permission", "permissions", "permit", "permitted"],
    title: "Pebble needs your OK for files",
    body: "To help in files opened from your computer, turn on “Allow access to file URLs” in Pebble’s details.",
  },
  "sits-out": {
    typed: "postpond",
    words: ["postponed", "postpone", "postpones", "postponing"],
    title: "Pebble sits this one out",
    body: "This editor keeps its text where extensions can’t read it, so Pebble stays out of its way.",
  },
  reload: {
    typed: "relod",
    words: ["reload", "reloadable", "reloading", "reloads"],
    title: "Reload to use Pebble here",
    body: "This tab was open before Pebble started, so Pebble isn’t in it yet.",
  },
};

/** The popup on a page Pebble can't (or can't yet) work in: why, and the way out if there is one. */
export function Elsewhere({ place }: { place: Away }) {
  const { title, body, typed, words } = COPY[place.kind];
  return (
    <section className="flex flex-col gap-3" aria-labelledby="elsewhere-title">
      <Scene typed={typed} words={words} />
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
 * A blue tile with a word being typed and the Island under it, running off
 * the tile's right edge: a glimpse of Pebble at work, not a diagram of it.
 */
function Scene({ typed, words }: { typed: string; words: string[] }) {
  return (
    <div
      aria-hidden
      className="relative h-[124px] overflow-hidden rounded-[18px] bg-[linear-gradient(135deg,#4F8DF0,#1D3C96)] px-5 pt-[27px]"
    >
      <style>{SCENE_CSS}</style>
      <p className="text-[15px] leading-5 text-white">
        <span className="border-b-2 border-white/55">{typed}</span>
        <span className="ml-px inline-block h-[17px] w-[1.5px] translate-y-[3px] bg-white" />
      </p>
      <div className="pebble-bar mt-2.5 flex h-10 w-max items-center gap-0.5 rounded-full bg-card p-0.5 text-foreground shadow-[0_10px_24px_-8px_rgb(8_20_63/0.55),0_1px_3px_rgb(8_20_63/0.25)]">
        {words.map((word, i) => (
          <span
            key={word}
            className={cn(
              "flex h-9 items-baseline gap-1.5 rounded-full px-3 pt-[11px] leading-none whitespace-nowrap",
              i === 0 && "bg-primary text-white",
            )}
          >
            <span className={cn("text-[11px] tabular-nums", i === 0 ? "text-white/80" : "text-muted-foreground/75")}>
              {i + 1}
            </span>
            <span className="text-[15px]">{word}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

// Transform and opacity only: the Island rises into place once, as it does at a caret.
const SCENE_CSS = `
.pebble-bar { transform-origin: 0 0; animation: pebble-bar .5s cubic-bezier(.23,1,.32,1) .08s both; }
@keyframes pebble-bar { from { opacity: 0; transform: translateY(5px) scale(.97); } }
@media (prefers-reduced-motion: reduce) { .pebble-bar { animation: none; } }
`;
