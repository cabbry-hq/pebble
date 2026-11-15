import type { Mark } from "@/lib/marks/types";
import type { NativeField } from "~/native";

/** The dismissed Marks of the box a field is in, for the last `size` boxes: the one asked for is remembered last. */
export function dismissedPerBox(size: number) {
  const perBox = new Map<string, Set<string>>();
  return (f: NativeField): Set<string> => {
    const key = boxKey(f);
    const set = perBox.get(key) ?? new Set<string>();
    perBox.delete(key);
    perBox.set(key, set);
    if (perBox.size > size) perBox.delete(perBox.keys().next().value ?? "");
    return set;
  };
}

/** The box the Marks are for: the app and window it's in. */
export interface Box {
  app: string;
  title: string;
}

export const sameBox = (box: Box | null, f: NativeField) => !!box && box.app === f.app && box.title === f.title;
export const boxKey = (f: NativeField) => `${f.app}\n${f.title}`;

/** A Mark found again by the next check: kept as it was, so it doesn't play its entrance again. */
export const sameMark = (m: Mark) => `${m.kind}:${m.start}:${m.end}:${m.text}`;
