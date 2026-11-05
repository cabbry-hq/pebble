import type { WxtStorageItem } from "#imports";
import { useCallback, useEffect, useState } from "react";

type Item<T> = WxtStorageItem<T, Record<string, unknown>>;

/** The last value seen for each storage item, so a page can render with it on its first frame. */
const known = new WeakMap<Item<unknown>, unknown>();

/**
 * Read storage items ahead of rendering (a route loader). The components that
 * then call `useStored` on them start with the value instead of `undefined`,
 * so a settings page never paints its switches in the wrong position first.
 */
export async function preloadStored(items: Item<any>[]): Promise<void> {
  await Promise.all(items.map(async (item) => known.set(item, await item.getValue())));
}

/**
 * A storage item as React state. Changes from any page (popup, options, the
 * background) arrive through `watch`, so every surface stays in sync.
 * `undefined` until the first read lands, unless `preloadStored` read it already.
 */
export function useStored<T>(item: Item<T>) {
  const [value, setValue] = useState<T | undefined>(() => known.get(item) as T | undefined);
  useEffect(() => {
    let live = true;
    const remember = (v: T) => {
      known.set(item, v);
      setValue(v);
    };
    void item.getValue().then((v) => live && remember(v));
    const unwatch = item.watch(remember);
    return () => {
      live = false;
      unwatch();
    };
  }, [item]);
  const set = useCallback(
    (next: T) => {
      known.set(item, next);
      setValue(next);
      void item.setValue(next);
    },
    [item],
  );
  return [value, set] as const;
}
