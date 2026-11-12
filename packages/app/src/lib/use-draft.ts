import { useEffect, useEffectEvent, useRef, useState } from "react";

/** Typing pauses this long before a field is saved. */
export const SAVE_AFTER_MS = 300;

/**
 * What a field shows while you type into it. `sent` once the save went out;
 * the stored value then catches up a moment later, when storage reports it.
 */
export type Draft<T> = { value: T; sent: boolean } | null;

/**
 * The draft once the stored value caught up with it: `null`, so the field
 * shows what's stored again. Until then, and while a save is still waiting
 * for the pause, the draft stays, so the field never shows the older value
 * (or an older save coming back) in between.
 */
export function settle<T>(draft: Draft<T>, stored: T, same: (a: T, b: T) => boolean): Draft<T> {
  return draft?.sent && same(stored, draft.value) ? null : draft;
}

/** The draft after its save went out, unless newer typing replaced it meanwhile. */
export function markSent<T>(draft: Draft<T>, value: T): Draft<T> {
  return draft && draft.value === value ? { value, sent: true } : draft;
}

/**
 * A stored value edited by typing, saved after a pause. Returns what the field
 * shows (the draft until storage has it, then the stored value) and the
 * setter for each keystroke. A save still waiting for the pause goes out when
 * the field unmounts (leaving the page, switching what it edits).
 *
 * `same` says when the stored value has caught up; give it one for objects,
 * which come back from storage as new copies.
 */
export function useDraft<T>(
  stored: T,
  save: (next: T) => void,
  { delay = SAVE_AFTER_MS, same = Object.is }: { delay?: number; same?: (a: T, b: T) => boolean } = {},
) {
  const [draft, setDraft] = useState<Draft<T>>(null);
  // Storage caught up: drop the draft in this render, before anything paints.
  const settled = settle(draft, stored, same);
  if (settled !== draft) setDraft(settled);

  const timer = useRef<number | undefined>(undefined);
  const pending = useRef<{ value: T } | null>(null);
  const send = (next: T) => {
    pending.current = null;
    save(next);
    setDraft((d) => markSent(d, next));
  };
  const set = (next: T) => {
    setDraft({ value: next, sent: false });
    pending.current = { value: next };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => send(next), delay);
  };
  const flush = useEffectEvent(() => {
    window.clearTimeout(timer.current);
    if (pending.current) send(pending.current.value);
  });
  useEffect(() => () => flush(), []);

  return { value: settled ? settled.value : stored, set, saving: settled !== null };
}
