import { type ReactNode } from "react";
import { KeyCaps } from "@/lib/keys";

export function LearnView({ word, learned, onLearn }: { word: string; learned: boolean; onLearn: () => void }) {
  return (
    // A very long word is cut in the middle of the pill; it is right there in the field.
    <div className="flex h-10 max-w-[min(420px,calc(100vw-32px))] items-center gap-2 pr-1.5 pl-3.5 text-[14px] whitespace-nowrap">
      {learned ? (
        <span className="flex min-w-0 font-medium">
          <span className="me-1 shrink-0">Learned</span>
          <span className="truncate text-primary">{word}</span>
        </span>
      ) : (
        <>
          <span className="flex min-w-0">
            <span className="me-1 shrink-0">Learn</span>
            <span className="truncate font-semibold">{word}</span>
            <span className="shrink-0">?</span>
          </span>
          <button
            type="button"
            onClick={onLearn}
            className="flex h-7 shrink-0 items-center gap-1.5 rounded-[12px] bg-primary px-2.5 text-[13px] font-medium text-primary-foreground"
          >
            Learn
            <KeyCaps
              hotkey="Enter"
              capClassName="border-primary-foreground/25 border-b-primary-foreground/40 bg-primary-foreground/15 text-primary-foreground shadow-none dark:border-primary-foreground/25 dark:bg-primary-foreground/15 dark:text-primary-foreground"
            />
          </button>
        </>
      )}
    </div>
  );
}

export function ConnectView({ reason, onOpen }: { reason: string; onOpen: () => void }) {
  return (
    // A reason too long for a narrow window wraps; the button keeps its line.
    <div className="flex min-h-10 max-w-[min(420px,calc(100vw-32px))] items-center gap-3 py-1.5 pr-1.5 pl-3.5 text-[14px]">
      <span className="min-w-0 leading-[1.35]">{reason}</span>
      <button
        type="button"
        onClick={onOpen}
        className="h-7 shrink-0 rounded-[12px] bg-primary px-2.5 text-[13px] font-medium whitespace-nowrap text-primary-foreground"
      >
        Open settings
      </button>
    </div>
  );
}

export function MessageView({ text, tone }: { text: string; tone: "error" | "info" }): ReactNode {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      // Up to three lines: a model error has to be readable, and there is no hover to reveal it.
      className="flex max-w-[min(420px,calc(100vw-32px))] items-start gap-2 px-3.5 py-[9px] text-[13px] leading-[18px] font-medium"
    >
      {tone === "error" && <span aria-hidden className="mt-[6px] size-1.5 shrink-0 rounded-full bg-destructive" />}
      <span className="line-clamp-3 min-w-0 [overflow-wrap:anywhere]">{text}</span>
    </div>
  );
}
