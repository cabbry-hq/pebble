import { useIsPresent, useReducedMotion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Island } from "@/components/island/Island";
import type { IslandState } from "@/components/island/state";
import type { IslandController } from "@/components/island/use-island";
import { Kbd } from "@/components/ui/kbd";
import { chargeKeyLabel, KeyCaps } from "@/lib/keys";
import * as settings from "@/lib/storage";
import { useResolvedTheme } from "@/lib/theme";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { useShadowMount } from "./shadow";

const FIRST = "I'll send the report tomorow";
const FIXED = "I'll send the report tomorrow";
const SECOND = " the numbers isnt final yet";
const REWRITES = [
  "I'll send the report tomorrow. The numbers aren't final yet.",
  "The numbers aren't final yet, so I'll send the report tomorrow.",
  "I'll send the report tomorrow, once the numbers are final.",
];

type Key = "tab" | "enter" | "charge" | null;

const HIDDEN: IslandState = { kind: "hidden" };

const candidates = (typed: string, words: string[], kind: "correction" | "completion"): IslandState => ({
  kind: "candidates",
  word: { word: typed, start: 0, end: typed.length },
  candidates: words.map((word) => ({ word, kind })),
  highlight: -1,
  picking: false,
});

/** What the Island shows while the last word of the first line is being typed. */
function whileTyping(text: string): IslandState {
  const typed = text.slice(text.lastIndexOf(" ") + 1);
  if (!text.startsWith(FIRST.slice(0, FIRST.lastIndexOf(" ") + 1)) || typed.length < 3) return HIDDEN;
  if (typed === "tomorow") return candidates(typed, ["tomorrow", "tomorrows", "tomorrow's"], "correction");
  return candidates(typed, ["tomorrow", "tomorrows"], "completion");
}

class Cancelled extends Error {}

/**
 * The welcome step's demo: the real Island, in its own shadow root, played
 * from a script of the states it really takes. A spelling gets fixed with
 * Tab and Enter, then a held key turns a rough sentence into three rewrites.
 * The text box is drawn, not real, so nothing here can take focus.
 * Lives inside the step's AnimatePresence (see useIsPresent).
 */
export function Demo() {
  // Leaving the step: hide the Island now, so it fades out with the card's content.
  const active = useIsPresent();
  const reduce = useReducedMotion();
  const [chargeKey] = useStored(settings.chargeKey);
  const [text, setText] = useState("");
  const [island, setIsland] = useState<IslandState>(HIDDEN);
  const [pressed, setPressed] = useState<Key>(null);
  const caret = useRef<HTMLSpanElement>(null);
  const field = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!active) {
      setIsland(HIDDEN);
      setPressed(null);
      return;
    }
    if (reduce) {
      // One still frame instead of a loop.
      setText(FIRST);
      setIsland(whileTyping(FIRST));
      return;
    }
    const abort = new AbortController();
    const sleep = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        if (abort.signal.aborted) return reject(new Cancelled());
        const id = window.setTimeout(resolve, ms);
        abort.signal.addEventListener("abort", () => {
          window.clearTimeout(id);
          reject(new Cancelled());
        });
      });
    const type = async (from: string, add: string, state?: (text: string) => IslandState) => {
      let text = from;
      for (const ch of add) {
        text += ch;
        setText(text);
        if (state) setIsland(state(text));
        // People type in bursts: a little slower after spaces.
        await sleep(ch === " " ? 120 : 55 + Math.random() * 45);
      }
      return text;
    };
    const press = async (key: Key, ms = 220) => {
      setPressed(key);
      await sleep(ms);
      setPressed(null);
    };

    const run = async () => {
      for (;;) {
        setText("");
        setIsland(HIDDEN);
        await sleep(700);

        // Spelling: the word is wrong, Tab starts picking, Enter takes it.
        await type("", FIRST, whileTyping);
        await sleep(900);
        await press("tab");
        setIsland({
          ...(whileTyping(FIRST) as Extract<IslandState, { kind: "candidates" }>),
          highlight: 0,
          picking: true,
        });
        await sleep(650);
        await press("enter");
        setText(FIXED);
        setIsland(HIDDEN);
        await sleep(500);

        // A rough sentence, then a held key: the pill fills, then rewrites stream in.
        const rough = await type(FIXED, SECOND);
        await sleep(600);
        setPressed("charge");
        setIsland({ kind: "charging", ms: 1000 });
        await sleep(1050);
        setPressed(null);
        setIsland({ kind: "generating", rewrites: [], original: rough });
        await sleep(900);
        const done: string[] = [];
        for (const rewrite of REWRITES) {
          const words = rewrite.split(" ");
          for (let i = 1; i <= words.length; i++) {
            setIsland({ kind: "generating", rewrites: [...done, words.slice(0, i).join(" ")], original: rough });
            await sleep(32);
          }
          done.push(rewrite);
        }
        setIsland({ kind: "rewrites", rewrites: REWRITES, original: rough, highlight: 0 });
        // Long enough to read the three rewrites before one is taken.
        await sleep(3400);
        await press("enter");
        setIsland(HIDDEN);
        setText(REWRITES[0]);
        await sleep(2600);
      }
    };
    run().catch((e: unknown) => {
      if (!(e instanceof Cancelled)) throw e;
    });
    return () => abort.abort();
  }, [active, reduce]);

  const key = chargeKey ?? "Alt";
  return (
    <div className="flex flex-col gap-3">
      <div
        ref={field}
        role="img"
        aria-label="Animated demo: a misspelled word is fixed with Tab and Enter, then holding a key turns a sentence into three rewrites."
        className="-mx-6 h-[208px] border-y border-border px-6 py-4 text-[16px] leading-6 sm:-mx-8 sm:px-8"
      >
        <span aria-hidden>
          {text}
          <span
            ref={caret}
            className="ml-px inline-block h-[19px] w-[1.5px] translate-y-[3px] animate-[pebble-blink_1.1s_steps(1)_infinite] bg-foreground"
          />
        </span>
      </div>
      <div aria-hidden className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <KeyCaps
            hotkey="Tab"
            capClassName={cn(
              "transition-[background-color,color,border-color] duration-150",
              pressed === "tab" && CAP_DOWN,
            )}
          />
          <span>then</span>
          <KeyCaps
            hotkey="Enter"
            capClassName={cn(
              "transition-[background-color,color,border-color] duration-150",
              pressed === "enter" && CAP_DOWN,
            )}
          />
          <span>fixes a spelling</span>
        </span>
        <span className="flex items-center gap-1.5">
          <span>Hold</span>
          <Kbd
            className={cn(
              "transition-[background-color,color,border-color] duration-150",
              pressed === "charge" && CAP_DOWN,
            )}
          >
            {chargeKeyLabel(key)}
          </Kbd>
          <span>to rewrite</span>
        </span>
      </div>
      <DemoIsland state={island} caret={caret} field={field} tick={text.length} chargeKey={key} />
    </div>
  );
}

const CAP_DOWN =
  "border-primary bg-primary text-primary-foreground dark:border-primary dark:bg-primary dark:text-primary-foreground";

/** The real Island component, fed a scripted state. It never takes input. */
function DemoIsland({
  state,
  caret,
  field,
  tick,
  chargeKey,
}: {
  state: IslandState;
  caret: React.RefObject<HTMLSpanElement | null>;
  field: React.RefObject<HTMLDivElement | null>;
  tick: number;
  chargeKey: settings.ChargeKey;
}) {
  const shadow = useShadowMount("pebble-demo");
  const theme = useResolvedTheme();
  useEffect(() => {
    // Inert: clicks and focus pass it by, and it stays out of the reading order.
    if (shadow) shadow.host.inert = true;
  }, [shadow]);

  const viewport = useMemo(
    () => (listener: (resized: boolean) => void) => {
      const onResize = () => listener(true);
      const onScroll = () => listener(false);
      window.addEventListener("resize", onResize);
      window.addEventListener("scroll", onScroll, { capture: true, passive: true });
      return () => {
        window.removeEventListener("resize", onResize);
        window.removeEventListener("scroll", onScroll, { capture: true });
      };
    },
    [],
  );

  if (!shadow) return null;
  const controller: IslandController = {
    state,
    anchor: () => {
      const r = caret.current?.getBoundingClientRect();
      const box = field.current?.getBoundingClientRect();
      if (!r || !box) return null;
      // On a page the Island only keeps clear of the window's edges. Here it
      // stays over the drawn box: at the caret while it fits, centred on the
      // box when it is the wider of the two (the rewrites list). It re-asks
      // whenever the Island changes size, so the width read here settles.
      const width = shadow.mount.querySelector<HTMLElement>("[popover]")?.offsetWidth ?? 0;
      const left =
        width > box.width - 16
          ? box.left + (box.width - width) / 2
          : Math.min(Math.max(r.left, box.left + 8), box.right - 8 - width);
      return { left, top: r.top, height: r.height };
    },
    anchorTick: tick,
    onViewportChange: viewport,
    enabled: true,
    highlightChanges: true,
    chargeKey,
    learnable: false,
    noKeys: false,
    preferAbove: false,
    history: [],
    styles: [],
    styleId: undefined,
    cycleStyle() {},
    setStyle() {},
    styleMenu() {},
    openStyles() {},
    next() {},
    previous() {},
    pick() {},
    acceptHighlighted() {},
    leavePickMode() {},
    dismiss() {},
    learn() {},
    submitInstruction() {},
    cancelComposer() {},
    backToRewrites() {},
    refine() {},
    moveRewrite() {},
    applyRewrite: async () => true,
    openSettings() {},
  };
  return createPortal(
    <div className={theme === "dark" ? "dark" : undefined} style={{ display: "contents", colorScheme: theme }}>
      <Island controller={controller} />
    </div>,
    shadow.mount,
  );
}
