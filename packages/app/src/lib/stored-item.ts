import { host } from "@/lib/host";

/**
 * One stored setting with a fallback: the shape of WXT's storage items
 * (`getValue`, `setValue`, `watch`), over the host's storage, so the same
 * items work in the extension and on desktop.
 */
export interface StoredItem<T> {
  /** The key it's stored under ("theme"), without WXT's "local:" area prefix. */
  readonly key: string;
  readonly fallback: T;
  getValue(): Promise<T>;
  setValue(value: T): Promise<void>;
  removeValue(): Promise<void>;
  /** Changes from anywhere, with the fallback for a removed value. Returns a stop. */
  watch(cb: (newValue: T, oldValue: T) => void): () => void;
}

/** `key` may keep WXT's "local:" prefix; values written before the host existed sit under the bare key. */
export function defineItem<T>(key: string, options: { fallback: T }): StoredItem<T> {
  const bare = key.replace(/^local:/, "");
  const { fallback } = options;
  return {
    key: bare,
    fallback,
    async getValue() {
      const got = await host().storage.get([bare]);
      return (got[bare] ?? fallback) as T;
    },
    // As WXT's items do: null or undefined removes the value, so reads get the fallback.
    setValue: (value) => (value == null ? host().storage.remove([bare]) : host().storage.set({ [bare]: value })),
    removeValue: () => host().storage.remove([bare]),
    watch(cb) {
      return host().storage.onChanged((changes) => {
        const change = changes[bare];
        // A write of an equal value is no change (as in WXT): a page that saves
        // what it was just told would otherwise answer itself forever.
        if (!change || sameValue(change.newValue, change.oldValue)) return;
        cb((change.newValue ?? fallback) as T, (change.oldValue ?? fallback) as T);
      });
    },
  };
}

/** Deep equality for stored (JSON) values. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(
    (k) => Object.hasOwn(b, k) && sameValue((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]),
  );
}
