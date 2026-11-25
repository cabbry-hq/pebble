import type { Mark } from "./types";

/** A Mark the writer dismissed is known by where its words start and what they are. */
export const dismissedKey = (m: Pick<Mark, "start" | "text">) => `${m.start}:${m.text}`;

/**
 * Carry dismissed Marks over an edit that replaced `[at, cut)` and moved the
 * text after it by `delta`: one after the edit moves with its words, so it
 * stays away; one the edit touched is forgotten (its words changed). Changes
 * `keys` in place, as the box keeps that set.
 */
export function shiftDismissed(keys: Set<string>, at: number, cut: number, delta: number): void {
  if (!delta && cut === at) return;
  const kept: string[] = [];
  for (const key of keys) {
    const colon = key.indexOf(":");
    const start = Number(key.slice(0, colon));
    const text = key.slice(colon + 1);
    if (start + text.length < at) kept.push(key);
    else if (start > cut) kept.push(dismissedKey({ start: start + delta, text }));
  }
  keys.clear();
  for (const key of kept) keys.add(key);
}
