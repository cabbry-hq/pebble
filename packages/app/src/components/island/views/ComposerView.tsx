import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { KeyCaps } from "@/lib/keys";
import { CAP, FOOTER_BUTTON } from "../look";
import type { IslandState } from "../state";
import { StyleChip } from "./StyleChip";

export function ComposerView({
  state,
  history,
  styles,
  styleId,
  onCycleStyle,
  onChooseStyle,
  onStyleMenu,
  onEditStyles,
  onSubmit,
  onCancel,
}: {
  state: Extract<IslandState, { kind: "composer" }>;
  history: string[];
  styles: { id: string; name: string }[];
  styleId: string | undefined;
  onCycleStyle: (delta: number) => void;
  onChooseStyle: (id: string) => void;
  onStyleMenu: (close: (() => void) | null) => void;
  onEditStyles: () => void;
  onSubmit: (instruction: string) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState(state.draft);
  const style = styles.find((st) => st.id === styleId) ?? styles[0];
  const [historyIndex, setHistoryIndex] = useState(-1);
  const input = useRef<HTMLTextAreaElement>(null);
  // One sweep of the waiting pill's blue band as the Composer opens, then gone.
  // Not over Rewrites: refining them is the same session going on, not a start.
  const [sheen, setSheen] = useState(!state.refining);

  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    const take = () => {
      if ((el.getRootNode() as ShadowRoot).activeElement === el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(el.value.length, el.value.length);
    };
    // When the Composer is the first view of a new Island, this runs before the
    // Island's popover is shown (child effects run before the parent's ref), and
    // a hidden popover can't take focus. Try again until it can, briefly: on
    // timers, not frames, since a reopened Island can wait a while for its first
    // frame and the writer's typing must land in the Composer meanwhile.
    let tries = 0;
    let id = 0;
    const attempt = () => {
      take();
      tries += 1;
      if ((el.getRootNode() as ShadowRoot).activeElement !== el && tries < 20) id = window.setTimeout(attempt, 16);
    };
    attempt();
    return () => window.clearTimeout(id);
  }, []);

  // Desktop: keys typed while the Composer was taking the keyboard come as a
  // longer draft. They go after what it opened with, before anything typed into it since.
  const opened = useRef(state.draft);
  useEffect(() => {
    const was = opened.current;
    if (state.draft === was || !state.draft.startsWith(was)) return;
    opened.current = state.draft;
    const added = state.draft.slice(was.length);
    setDraft((d) => (d.startsWith(was) ? was + added + d.slice(was.length) : d + added));
  }, [state.draft]);

  // Grow with the text, up to five lines. Measured again a frame later, once
  // the Island is laid out.
  useLayoutEffect(() => {
    const el = input.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "0px";
      el.style.height = `${Math.min(Math.max(el.scrollHeight, 28), 112)}px`;
    };
    fit();
    const id = requestAnimationFrame(fit);
    return () => cancelAnimationFrame(id);
  }, [draft]);

  return (
    <div className="relative flex w-[min(420px,calc(100vw-32px))] flex-col gap-1.5 p-2">
      {sheen && <span aria-hidden className="island-sheen island-sheen-once" onAnimationEnd={() => setSheen(false)} />}
      <textarea
        ref={input}
        rows={1}
        value={draft}
        placeholder={
          state.refining
            ? "How should these change?"
            : state.writing
              ? "What should it write?"
              : "Tell it what you want…"
        }
        aria-label="Instruction"
        onChange={(e) => {
          setDraft(e.target.value);
          setHistoryIndex(-1);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            onSubmit(draft);
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          } else if (e.key === "Tab" && styles.length > 1) {
            e.preventDefault();
            onCycleStyle(e.shiftKey ? -1 : 1);
          } else if (e.key === "ArrowUp" && (draft === "" || historyIndex >= 0) && history.length) {
            e.preventDefault();
            const next = Math.min(historyIndex + 1, history.length - 1);
            setHistoryIndex(next);
            setDraft(history[next]);
          } else if (e.key === "ArrowDown" && historyIndex >= 0) {
            e.preventDefault();
            const next = historyIndex - 1;
            setHistoryIndex(next);
            setDraft(next < 0 ? "" : history[next]);
          }
        }}
        className="block w-full resize-none bg-transparent px-1.5 py-1 text-[14px] leading-5 text-foreground outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center justify-between px-1.5 text-[12px] text-muted-foreground">
        {style && (
          <StyleChip
            style={style}
            styles={styles}
            input={input}
            onChoose={onChooseStyle}
            onOpenChange={onStyleMenu}
            onEdit={onEditStyles}
          />
        )}
        <span className="-mr-1 ml-auto flex items-center gap-0.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={() => onSubmit(draft)}
            disabled={state.writing && !draft.trim()}
            className={FOOTER_BUTTON}
          >
            <KeyCaps hotkey="Enter" capClassName={CAP} /> send
          </button>
          <button type="button" tabIndex={-1} onClick={onCancel} className={FOOTER_BUTTON}>
            <KeyCaps hotkey="Escape" capClassName={CAP} /> {state.refining ? "back" : "close"}
          </button>
        </span>
      </div>
    </div>
  );
}
