import { IconChevronLeft } from "@tabler/icons-react";
import { animate, AnimatePresence, motion, useReducedMotion, type AnimationPlaybackControls } from "motion/react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { useElectronApps } from "@/lib/electron-apps";
import { host } from "@/lib/host";
import { KeyCaps } from "@/lib/keys";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { AiStep } from "./ai-step";
import { Heading } from "./choices";
import { Demo } from "./Demo";
import { DesktopStep } from "./desktop-step";
import { ElectronStep } from "./electron-step";
import { answersEnter, typing } from "./keys";
import { SkipSignInDialog, useUnfinishedProvider } from "./skip-dialog";
import { KeyStep, ModeStep, ThemeStep, TryStep } from "./steps";

const STEPS = ["welcome", "ai", "key", "mode", "theme", "desktop", "electron", "try"] as const;
type Step = (typeof STEPS)[number];
/** Only asked when rewrites are on. */
const REWRITE_STEPS: readonly Step[] = ["key", "mode"];
/** Only asked on desktop. */
const DESKTOP_STEPS: readonly Step[] = ["desktop"];

/**
 * Opened once, on install: one card, one question at a time. Every answer is
 * saved the moment it is picked, so leaving halfway keeps what was chosen and
 * every step can be skipped. The same choices live in Settings afterwards.
 */
export function App() {
  const [rewrites] = useStored(settings.rewritesEnabled);
  const desktop = host().kind === "desktop";
  // Linux: asked only when there are Electron apps to open up.
  const electron = useElectronApps();
  // Once offered, the step stays: turning apps on reads the list again.
  const [offerElectron, setOfferElectron] = useState(false);
  if (!offerElectron && electron.apps?.length) setOfferElectron(true);
  const [electronOn, setElectronOn] = useState<string[]>([]);
  const steps = STEPS.filter(
    (s) =>
      (rewrites !== false || !REWRITE_STEPS.includes(s)) &&
      (desktop || !DESKTOP_STEPS.includes(s)) &&
      (s !== "electron" || offerElectron),
  );
  const [step, setStep] = useState<Step>("welcome");
  const index = Math.max(0, steps.indexOf(step));
  const last = index === steps.length - 1;
  const continueRef = useRef<HTMLButtonElement>(null);

  const advance = () => (last ? void closeTab() : setStep(steps[index + 1]));
  // Leaving the rewrites step with ChatGPT or OpenRouter picked but not set up asks first.
  const unfinished = useUnfinishedProvider();
  const [asking, setAsking] = useState(false);
  const next = () => (step === "ai" && unfinished ? setAsking(true) : advance());
  const back = () => index > 0 && setStep(steps[index - 1]);

  // Enter continues from anywhere but a text box or a button (those keep their own Enter).
  // The confirmation's own buttons answer Enter while it's open.
  const continueOnEnter = useEffectEvent(() => !asking && next());
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (typing(e) || answersEnter(e)) return;
      e.preventDefault();
      continueOnEnter();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="flex min-h-dvh flex-col bg-[oklch(0.985_0.004_250)] text-foreground dark:bg-background">
      <header className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 px-5 py-5 sm:px-8 sm:py-6">
        <span className="flex items-center gap-2.5 text-[15px] font-semibold tracking-[-0.01em]">
          <img src="/icon/96.png" alt="" className="size-6" />
          {/* On a phone the progress needs the room; the icon stays. */}
          <span className="max-sm:sr-only">Pebble</span>
        </span>
        <Progress count={steps.length} index={index} />
        {/* Hidden, not removed, on the last step: the header keeps its height. */}
        <Button
          variant="ghost"
          size="sm"
          className={cn("justify-self-end text-muted-foreground", last && "invisible")}
          onClick={() => void closeTab()}
        >
          Skip setup
        </Button>
      </header>

      <main className="flex flex-1 justify-center px-4 pt-[min(10vh,88px)] pb-16">
        <div className="h-fit w-full max-w-[528px] rounded-[28px] bg-card p-6 shadow-[0_30px_60px_-20px_rgb(20_30_70/0.25),0_4px_12px_-4px_rgb(0_0_0/0.08),0_0_0_1px_rgb(0_0_0/0.05)] sm:p-8 dark:shadow-[0_30px_60px_-20px_rgb(0_0_0/0.6),0_0_0_1px_rgb(255_255_255/0.08)]">
          <AutoHeight className="-mx-6 px-6 sm:-mx-8 sm:px-8">
            <AnimatePresence mode="wait" initial={false}>
              <motion.section
                key={step}
                aria-labelledby={`${step}-title`}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.23, 1, 0.32, 1] }}
              >
                <StepView
                  step={step}
                  onCommit={next}
                  electron={{ ...electron, turnedOn: electronOn, setTurnedOn: setElectronOn }}
                />
              </motion.section>
            </AnimatePresence>
          </AutoHeight>

          <footer className="mt-7 flex items-center justify-between">
            {index > 0 ? (
              <Button variant="ghost" className="-ml-3 h-10 px-3 text-muted-foreground" onClick={back}>
                <IconChevronLeft className="size-4" stroke={2} />
                Back
              </Button>
            ) : (
              <span />
            )}
            <button
              ref={continueRef}
              type="button"
              onClick={next}
              className="flex h-10 items-center gap-2.5 rounded-full bg-foreground pr-2 pl-4.5 text-[14px] font-medium text-background transition-[background-color,translate] duration-150 outline-none hover:bg-foreground/85 focus-visible:ring-3 focus-visible:ring-ring/40 active:translate-y-px"
            >
              {step === "welcome" ? "Get started" : last ? "Done" : "Continue"}
              <KeyCaps
                hotkey="Enter"
                capClassName="border-transparent bg-background/15 text-background shadow-none dark:border-transparent dark:bg-background/15 dark:text-background"
              />
            </button>
          </footer>
        </div>
      </main>
      {unfinished && (
        <SkipSignInDialog
          missing={unfinished}
          open={asking}
          onStay={() => setAsking(false)}
          onSkip={() => {
            setAsking(false);
            advance();
          }}
        />
      )}
    </div>
  );
}

/** One dash per step; the ones done and the current one are filled. */
function Progress({ count, index }: { count: number; index: number }) {
  return (
    <div className="flex items-center gap-3">
      <div
        role="progressbar"
        aria-valuemin={1}
        aria-valuemax={count}
        aria-valuenow={index + 1}
        aria-label="Setup"
        className="flex gap-1.5"
      >
        {Array.from({ length: count }, (_, i) => (
          <span
            key={i}
            className={cn(
              "h-1 w-5 rounded-full transition-[background-color] duration-300",
              i <= index ? "bg-primary" : "bg-foreground/10",
            )}
          />
        ))}
      </div>
      <span className="hidden text-[12.5px] text-muted-foreground tabular-nums sm:inline">
        {index + 1} of {count}
      </span>
    </div>
  );
}

function StepView({
  step,
  onCommit,
  electron,
}: {
  step: Step;
  onCommit: () => void;
  electron: ReturnType<typeof useElectronApps> & { turnedOn: string[]; setTurnedOn: (ids: string[]) => void };
}) {
  switch (step) {
    case "welcome":
      return (
        <>
          <Heading id="welcome-title" title="Meet Pebble">
            Spelling help in every text box, and a rewrite whenever you hold a key. A few quick choices and you're set.
          </Heading>
          <div className="mt-6">
            <Demo />
          </div>
        </>
      );
    case "ai":
      return <AiStep onCommit={onCommit} />;
    case "key":
      return <KeyStep onCommit={onCommit} />;
    case "mode":
      return <ModeStep onCommit={onCommit} />;
    case "theme":
      return <ThemeStep onCommit={onCommit} />;
    case "desktop":
      return <DesktopStep onCommit={onCommit} />;
    case "electron":
      return electron.apps?.length ? (
        <ElectronStep
          apps={electron.apps}
          set={electron.set}
          error={electron.error}
          turnedOn={electron.turnedOn}
          setTurnedOn={electron.setTurnedOn}
          onCommit={onCommit}
        />
      ) : null;
    case "try":
      return <TryStep />;
  }
}

/**
 * The card follows its content's height with a short spring on the outer box
 * (the card is its own layer; nothing else on the page reflows with it).
 */
function AutoHeight({ children, className }: { children: ReactNode; className?: string }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  useLayoutEffect(() => {
    const o = outer.current!;
    const i = inner.current!;
    let last = i.offsetHeight;
    o.style.height = `${last}px`;
    let running: AnimationPlaybackControls | undefined;
    const observer = new ResizeObserver(() => {
      const h = i.offsetHeight;
      if (h === last) return;
      last = h;
      running?.stop();
      if (reduce) o.style.height = `${h}px`;
      else running = animate(o, { height: `${h}px` }, { type: "spring", bounce: 0, duration: 0.38 });
    });
    observer.observe(i);
    return () => {
      observer.disconnect();
      running?.stop();
    };
  }, [reduce]);
  return (
    // clip, with a margin: focus rings on the edge rows stay whole.
    <div ref={outer} className={cn("overflow-clip [overflow-clip-margin:8px]", className)}>
      <div ref={inner}>{children}</div>
    </div>
  );
}

async function closeTab() {
  await host().closeWindow();
}
