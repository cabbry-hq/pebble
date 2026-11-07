import {
  IconAlertCircle,
  IconChevronLeft,
  IconCircleCheckFilled,
  IconExternalLink,
  IconPin,
  IconPuzzle,
} from "@tabler/icons-react";
import { animate, AnimatePresence, motion, useReducedMotion, type AnimationPlaybackControls } from "motion/react";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { browser } from "#imports";
import { ModelPicker } from "@/components/model-picker";
import { SharedLayoutBg } from "@/components/motion/shared-layout-bg";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CHARGE_KEY_LABELS, isMac, KeyCaps } from "@/lib/keys";
import { request } from "@/lib/messages";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { Demo } from "./Demo";
import { Practice } from "./Practice";

const STEPS = ["welcome", "ai", "key", "mode", "theme", "try"] as const;
type Step = (typeof STEPS)[number];
/** Only asked when rewrites are on. */
const REWRITE_STEPS: readonly Step[] = ["key", "mode"];

/**
 * Opened once, on install: one card, one question at a time. Every answer is
 * saved the moment it is picked, so leaving halfway keeps what was chosen and
 * every step can be skipped. The same choices live in Settings afterwards.
 */
export function App() {
  const [rewrites] = useStored(settings.rewritesEnabled);
  const steps = STEPS.filter((s) => rewrites !== false || !REWRITE_STEPS.includes(s));
  const [step, setStep] = useState<Step>("welcome");
  const index = Math.max(0, steps.indexOf(step));
  const last = index === steps.length - 1;
  const continueRef = useRef<HTMLButtonElement>(null);

  const next = () => (last ? void closeTab() : setStep(steps[index + 1]));
  const back = () => index > 0 && setStep(steps[index - 1]);

  // Enter continues from anywhere but a text box or a button (those keep their own Enter).
  const nextRef = useRef(next);
  nextRef.current = next;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (typing(e) || answersEnter(e)) return;
      e.preventDefault();
      nextRef.current();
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
                <StepView step={step} onCommit={next} />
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

function StepView({ step, onCommit }: { step: Step; onCommit: () => void }) {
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
    case "try":
      return <TryStep />;
  }
}

function Heading({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h1 id={id} className="text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] text-balance">
        {title}
      </h1>
      <p className="max-w-[46ch] text-[14.5px] leading-[1.55] text-muted-foreground">{children}</p>
    </div>
  );
}

// ---- Steps ---------------------------------------------------------------------

type AiChoice = settings.Provider | "off";

function AiStep({ onCommit }: { onCommit: () => void }) {
  const [enabled, setEnabled] = useStored(settings.rewritesEnabled);
  const [provider, setProvider] = useStored(settings.provider);
  if (enabled === undefined || provider === undefined)
    return (
      <Heading id="ai-title" title="Where should rewrites come from?">
        {AI_LEAD}
      </Heading>
    );
  const value: AiChoice = !enabled ? "off" : (provider ?? "chatgpt");
  return (
    <>
      <Heading id="ai-title" title="Where should rewrites come from?">
        {AI_LEAD}
      </Heading>
      <Choices<AiChoice>
        labelledBy="ai-title"
        value={value}
        onCommit={onCommit}
        onChange={(v) => {
          if (v === "off") return setEnabled(false);
          setEnabled(true);
          setProvider(v);
        }}
        options={[
          { value: "chatgpt", label: "ChatGPT", hint: "Uses your ChatGPT plan" },
          { value: "openrouter", label: "OpenRouter", hint: "Your own key, any model" },
          { value: "off", label: "Not now", hint: "Spelling only, works offline" },
        ]}
      />
      {value === "chatgpt" && <ChatgptPanel />}
      {value === "openrouter" && <OpenRouterPanel />}
    </>
  );
}

const AI_LEAD =
  "Hold a key in any text box and Pebble offers three rewrites of what you wrote. Spelling help works either way.";

/** The chosen answer's details, on the card itself under a hairline. */
function Panel({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-col gap-3 border-t border-border pt-5 text-[13.5px] leading-5">{children}</div>;
}

function ChatgptPanel() {
  const [credentials] = useStored(settings.chatgptCredentials);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (credentials === undefined) return null;

  if (credentials) {
    return (
      <Panel>
        <span className="flex items-center gap-2 font-medium">
          <IconCircleCheckFilled aria-hidden className="size-[18px] shrink-0 text-primary" />
          Signed in{credentials.email ? ` as ${credentials.email}` : ""}
        </span>
      </Panel>
    );
  }
  const signIn = async () => {
    setSigningIn(true);
    setError(null);
    try {
      await request("auth:chatgpt:signIn", null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSigningIn(false);
    }
  };
  return (
    <Panel>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="max-w-[34ch] text-muted-foreground">
          {signingIn
            ? "Finish signing in on the tab that opened. It closes by itself."
            : "Sign in with your ChatGPT account."}
        </span>
        <Button disabled={signingIn} onClick={() => void signIn()}>
          {signingIn ? "Waiting for sign-in…" : "Sign in with ChatGPT"}
        </Button>
      </div>
      {error && (
        <span role="alert" className="flex items-start gap-1.5 text-destructive">
          <IconAlertCircle aria-hidden className="mt-px size-4 shrink-0" stroke={2} />
          {error}
        </span>
      )}
    </Panel>
  );
}

function OpenRouterPanel() {
  const [key, setKey] = useStored(settings.openrouterKey);
  const [model, setModel] = useStored(settings.openrouterModel);
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  if (key === undefined) return null;
  return (
    <Panel>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={id} className="font-medium">
            API key
          </label>
          <a
            className="inline-flex items-center gap-0.5 text-[13px] text-primary underline-offset-2 hover:underline"
            href="https://openrouter.ai/settings/keys"
            target="_blank"
            rel="noreferrer"
          >
            Create a key <IconExternalLink className="size-3" />
          </a>
        </div>
        <Input
          id={id}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="sk-or-…"
          value={draft ?? key ?? ""}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft === null) return;
            setKey(draft.trim() || null);
            setDraft(null);
          }}
        />
        <span className="text-[12.5px] text-muted-foreground">Stays in this browser.</span>
      </div>
      {key && (
        <div className="flex flex-col gap-1.5">
          <span className="font-medium">Model</span>
          <ModelPicker provider="openrouter" value={model ?? null} onChange={setModel} className="w-full" />
        </div>
      )}
    </Panel>
  );
}

const KEY_HINTS: Record<settings.ChargeKey, string> = isMac
  ? { Alt: "Either Option key", AltRight: "Left Option stays free", Control: "Either Control key" }
  : { Alt: "Either Alt key", AltRight: "Left Alt stays free for menus", Control: "Either Ctrl key" };

function KeyStep({ onCommit }: { onCommit: () => void }) {
  const [key, setKey] = useStored(settings.chargeKey);
  return (
    <>
      <Heading id="key-title" title="Which key do you hold to rewrite?">
        Hold it in any text box and Pebble rewrites what you wrote. A quick tap opens a box to say what to change.
      </Heading>
      {key && (
        <Choices<settings.ChargeKey>
          labelledBy="key-title"
          value={key}
          onChange={setKey}
          onCommit={onCommit}
          options={(["Alt", "AltRight", "Control"] as const).map((k) => ({
            value: k,
            label: CHARGE_KEY_LABELS[k],
            hint: KEY_HINTS[k],
          }))}
        />
      )}
    </>
  );
}

function ModeStep({ onCommit }: { onCommit: () => void }) {
  const [mode, setMode] = useStored(settings.writingMode);
  return (
    <>
      <Heading id="mode-title" title="When you pick a rewrite">
        What happens to the text you wrote. Each rewrite still offers the other two.
      </Heading>
      {mode && (
        <Choices<settings.WritingMode>
          labelledBy="mode-title"
          value={mode}
          onChange={setMode}
          onCommit={onCommit}
          options={[
            { value: "replace", label: "Replace your text", hint: "Most people pick this" },
            { value: "insert", label: "Insert, keep yours", hint: "Goes in at the caret" },
            { value: "copy", label: "Copy", hint: "The page is left alone" },
          ]}
        />
      )}
    </>
  );
}

function ThemeStep({ onCommit }: { onCommit: () => void }) {
  const [theme, setTheme] = useStored(settings.theme);
  return (
    <>
      <Heading id="theme-title" title="Light or dark?">
        For the suggestions under your words, the toolbar button and Settings.
      </Heading>
      {theme && (
        <Choices<settings.ThemeSetting>
          labelledBy="theme-title"
          value={theme}
          onChange={setTheme}
          onCommit={onCommit}
          options={[
            { value: "system", label: "Match my computer", hint: "Switches with it" },
            { value: "page", label: "Match each site", hint: "Dark on dark sites" },
            { value: "light", label: "Light" },
            { value: "dark", label: "Dark" },
          ]}
        />
      )}
    </>
  );
}

function TryStep() {
  const [rewrites] = useStored(settings.rewritesEnabled);
  const [key] = useStored(settings.chargeKey);
  return (
    <>
      <Heading id="try-title" title="Try it here">
        Type a word wrong, like <span className="font-medium text-foreground">nolij</span>, then press Tab and Enter.
        {rewrites !== false && ` Or write a sentence and hold ${CHARGE_KEY_LABELS[key ?? "Alt"]}.`}
      </Heading>
      <div className="mt-5">
        <Practice placeholder="Start typing…" />
      </div>
      <p className="mt-4 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] leading-5 text-muted-foreground">
        To keep Pebble one click away, open
        <IconPuzzle aria-label="Extensions" className="size-4 text-foreground" stroke={1.75} />
        in the toolbar and press
        <IconPin aria-label="Pin" className="size-4 text-foreground" stroke={1.75} />
        next to Pebble.
      </p>
    </>
  );
}

// ---- Pieces --------------------------------------------------------------------

interface Option<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

/**
 * Numbered answers, one of them picked. A digit picks, the arrows move, Enter
 * on an answer picks it and continues.
 */
function Choices<T extends string>({
  labelledBy,
  value,
  options,
  onChange,
  onCommit,
}: {
  labelledBy: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  onCommit: () => void;
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const optionsRef = useRef({ options, onChange });
  optionsRef.current = { options, onChange };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || typing(e)) return;
      const n = Number(e.key);
      const { options, onChange } = optionsRef.current;
      if (!Number.isInteger(n) || n < 1 || n > options.length) return;
      e.preventDefault();
      onChange(options[n - 1].value);
      refs.current[n - 1]?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const move = (from: number, delta: number) => {
    const i = (from + delta + options.length) % options.length;
    onChange(options[i].value);
    refs.current[i]?.focus();
  };

  // The picked answer sits on one primary pill that slides between rows.
  return (
    <SharedLayoutBg
      role="radiogroup"
      aria-labelledby={labelledBy}
      activeKey={value}
      inset={0}
      fade="opacity"
      pillClassName="bg-primary dark:bg-[oklch(0.52_0.2_259)]"
      className="mt-6 gap-1.5"
    >
      {options.map((o, i) => {
        const on = o.value === value;
        return (
          <div key={o.value}>
            <button
              ref={(el) => {
                refs.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(o.value)}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowRight") {
                  e.preventDefault();
                  move(i, 1);
                } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
                  e.preventDefault();
                  move(i, -1);
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  onChange(o.value);
                  onCommit();
                }
              }}
              className={cn(
                "flex min-h-12 w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-left text-[15px] outline-none",
                "transition-[background-color,color] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card",
                on ? "text-primary-foreground" : "hover:bg-muted",
              )}
            >
              <span
                aria-hidden
                className={cn(
                  "w-3 shrink-0 text-[13px] tabular-nums transition-[color] duration-150",
                  on ? "text-primary-foreground/85" : "text-muted-foreground",
                )}
              >
                {i + 1}
              </span>
              <span className="min-w-0 flex-1 font-medium">{o.label}</span>
              {o.hint && (
                <span
                  className={cn(
                    "shrink-0 text-right text-[12.5px] transition-[color] duration-150",
                    on ? "text-primary-foreground/85" : "text-muted-foreground",
                  )}
                >
                  {o.hint}
                </span>
              )}
            </button>
          </div>
        );
      })}
    </SharedLayoutBg>
  );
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

/** The key went to something that types or picks on its own: a field, a menu, or the Island. */
function typing(e: KeyboardEvent): boolean {
  const target = e.composedPath()[0];
  if (!(target instanceof HTMLElement)) return false;
  // Inside a shadow root (the Island's Composer), closest() can't see the host.
  if (target.getRootNode() instanceof ShadowRoot) return true;
  if (target.isContentEditable || target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)
    return true;
  return target.closest("[role=listbox],[role=menu],[role=combobox]") !== null;
}

/** Buttons and links answer Enter themselves; so do answers (Choices). */
function answersEnter(e: KeyboardEvent): boolean {
  const target = e.composedPath()[0];
  return target instanceof HTMLElement && target.closest("button,a") !== null;
}

async function closeTab() {
  const tab = await browser.tabs.getCurrent();
  if (tab?.id !== undefined) await browser.tabs.remove(tab.id);
  else window.close();
}
