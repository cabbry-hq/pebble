import { IconArrowUpRight, IconRefresh } from "@tabler/icons-react";
import { browser } from "#imports";
import { Button } from "@/components/ui/button";
import type { Place } from "~/lib/here";
import { Scene } from "./Scene";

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
    title: import.meta.env.FIREFOX ? "Pebble can’t help on Firefox Add-ons" : "Pebble can’t help on the Web Store",
    body: "The browser keeps its extension store closed to extensions. Pebble works on every other site.",
  },
  "file-blocked": {
    typed: "permision",
    words: ["permission", "permissions", "permit", "permitted"],
    title: "Pebble needs your OK for files",
    body: "To help in files opened from your computer, turn on “Allow access to file URLs” in Pebble’s details.",
  },
  "file-closed": {
    typed: "closd",
    words: ["closed", "close", "closes", "closer"],
    title: "Pebble can’t help in files",
    body: "Firefox keeps files opened from your computer closed to extensions. On any website, Pebble is there when you type.",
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
