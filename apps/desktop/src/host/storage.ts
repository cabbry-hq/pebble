import { load } from "@tauri-apps/plugin-store";
import type { HostStorage, StorageChange } from "@/lib/host";

/** Settings live in this file, which the Rust side owns and saves (`%APPDATA%\\pebble\\settings.json`). */
const FILE = "settings.json";

/** `undefined` too (a removed key), which `JSON.stringify` leaves undefined. */
const json = (value: unknown) => (value === undefined ? "undefined" : JSON.stringify(value));
const same = (a: unknown, b: unknown) => json(a) === json(b);

/**
 * The shared settings over Tauri's store. Every window loads the same file and
 * hears every change to it, from this window or another. A copy of what's
 * there is kept here, so a change can say what the value was before. The
 * store echoes each write (a set always, a delete when the key was there) to
 * every window, so this one notes its own writes and skips their echoes: two
 * quick writes to one key would otherwise flip it back for a moment.
 */
export function fileStorage(): HostStorage {
  const listeners = new Set<(changes: Record<string, StorageChange>) => void>();
  const cache = new Map<string, unknown>();
  /** This window's writes the store hasn't echoed yet, by key, oldest first. */
  const pending = new Map<string, string[]>();
  const wrote = (key: string, value: unknown) => pending.set(key, [...(pending.get(key) ?? []), json(value)]);
  const tell = (changes: Record<string, StorageChange>) => {
    if (Object.keys(changes).length) for (const listener of listeners) listener(changes);
  };
  const ready = (async () => {
    const store = await load(FILE, { autoSave: 100, defaults: {} });
    for (const [key, value] of await store.entries()) cache.set(key, value);
    await store.onChange((key, value) => {
      const mine = pending.get(key) ?? [];
      const at = mine.indexOf(json(value));
      if (at >= 0) {
        // This window's own write coming back; any older ones were overtaken.
        if (at + 1 < mine.length) pending.set(key, mine.slice(at + 1));
        else pending.delete(key);
        return;
      }
      const before = cache.get(key);
      if (same(before, value)) return;
      if (value === undefined) cache.delete(key);
      else cache.set(key, value);
      tell({ [key]: { oldValue: before, newValue: value } });
    });
    return store;
  })();

  return {
    async get(keys) {
      await ready;
      const out: Record<string, unknown> = {};
      for (const key of keys ?? cache.keys()) if (cache.has(key)) out[key] = structuredClone(cache.get(key));
      return out;
    },
    async set(items) {
      const store = await ready;
      const changes: Record<string, StorageChange> = {};
      for (const [key, value] of Object.entries(items)) {
        const before = cache.get(key);
        cache.set(key, structuredClone(value));
        wrote(key, value);
        if (!same(before, value)) changes[key] = { oldValue: before, newValue: value };
      }
      tell(changes);
      await Promise.all(Object.entries(items).map(([key, value]) => store.set(key, value)));
    },
    async remove(keys) {
      const store = await ready;
      const changes: Record<string, StorageChange> = {};
      for (const key of keys) {
        if (!cache.has(key)) continue;
        changes[key] = { oldValue: cache.get(key) };
        cache.delete(key);
        wrote(key, undefined);
      }
      tell(changes);
      await Promise.all(keys.map((key) => store.delete(key)));
    },
    onChanged(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
  };
}
