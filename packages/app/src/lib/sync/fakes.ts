import { vi } from "vitest";
import { setHost, type HostStorage, type PebbleHost, type StorageChange } from "@/lib/host";

/** Test doubles for sync's tests: devices with their own storage, and the server. */

/** A device: its own stored settings, as the host gives them. */
export function device(kind: "extension" | "desktop", initial: Record<string, unknown>): PebbleHost {
  const data = new Map(Object.entries(structuredClone(initial)));
  const listeners = new Set<(changes: Record<string, StorageChange>) => void>();
  const storage: HostStorage = {
    get: async (keys) =>
      Object.fromEntries(
        (keys ?? [...data.keys()]).filter((k) => data.has(k)).map((k) => [k, structuredClone(data.get(k))]),
      ),
    async set(items) {
      const changes: Record<string, StorageChange> = {};
      for (const [k, v] of Object.entries(items)) {
        changes[k] = { oldValue: data.get(k), newValue: v };
        data.set(k, structuredClone(v));
      }
      for (const l of listeners) l(changes);
    },
    async remove(keys) {
      for (const k of keys) data.delete(k);
    },
    onChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return { kind, storage } as unknown as PebbleHost;
}

/** Pebble's sync server, in memory: the same rules as apps/sync. */
export function fakeServer() {
  const vaults = new Map<string, { version: number; data: string }>();
  const fetch = vi.fn<typeof globalThis.fetch>(async (input, init) => {
    const id = (input as string).split("/").pop()!;
    const vault = vaults.get(id);
    const reply = (status: number, body?: unknown) =>
      new Response(body === undefined ? null : JSON.stringify(body), { status });
    if (init?.method === "GET") return vault ? reply(200, vault) : reply(404, { error: "none" });
    if (init?.method === "DELETE") {
      vaults.delete(id);
      return reply(204);
    }
    const { base, data } = JSON.parse(init?.body as string) as { base: number; data: string };
    if ((vault?.version ?? 0) !== base) return vault ? reply(409, vault) : reply(409, { error: "gone" });
    vaults.set(id, { version: base + 1, data });
    return reply(200, { version: base + 1 });
  });
  return { vaults, fetch };
}

export const pro = { syncEnabled: true, license: { paid: true, key: "ABCD-1234" } };
export const read = async (d: PebbleHost, key: string) => {
  setHost(d);
  return (await d.storage.get([key]))[key];
};
