import type { WxtStorageItem } from "#imports";
import { useCallback, useEffect, useState } from "react";

/**
 * A storage item as React state. Changes from any page (popup, options, the
 * background) arrive through `watch`, so every surface stays in sync.
 * `undefined` until the first read lands.
 */
export function useStored<T>(item: WxtStorageItem<T, Record<string, unknown>>) {
  const [value, setValue] = useState<T | undefined>(undefined);
  useEffect(() => {
    let live = true;
    void item.getValue().then((v) => live && setValue(v));
    const unwatch = item.watch((v) => setValue(v));
    return () => {
      live = false;
      unwatch();
    };
  }, [item]);
  const set = useCallback(
    (next: T) => {
      setValue(next);
      void item.setValue(next);
    },
    [item],
  );
  return [value, set] as const;
}
