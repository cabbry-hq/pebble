import { useEffect, useEffectEvent, useRef, type ReactNode } from "react";
import { SharedLayoutBg } from "@/components/motion/shared-layout-bg";
import { cn } from "@/lib/utils";
import { typing } from "./keys";

export function Heading({ id, title, children }: { id: string; title: string; children: ReactNode }) {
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

export interface Option<T extends string> {
  value: T;
  label: string;
  hint?: string;
}

/**
 * Numbered answers, one of them picked. A digit picks, the arrows move, Enter
 * on an answer picks it and continues.
 */
export function Choices<T extends string>({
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
  const pickByDigit = useEffectEvent((e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey || typing(e)) return;
    // A digit while a dialog (the skip confirmation) is up isn't an answer to this
    // question, even in the frame before the dialog takes focus.
    if (document.querySelector("[role=dialog]")) return;
    const n = Number(e.key);
    if (!Number.isInteger(n) || n < 1 || n > options.length) return;
    e.preventDefault();
    onChange(options[n - 1].value);
    refs.current[n - 1]?.focus();
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => pickByDigit(e);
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
