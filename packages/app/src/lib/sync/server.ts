import type { SyncKeys } from "./keys";

/** Pebble's sync server (apps/sync). WXT_SYNC_URL points a build at another stage. */
const env = import.meta.env as Record<string, string | undefined>;
export const SYNC_URL = env.WXT_SYNC_URL || "https://sync.cabbry.com";

/** The vault as the server holds it: encrypted, at a version. */
export interface Stored {
  version: number;
  data: string;
}

/** Another device wrote first: what's there now. */
export class Conflict {
  constructor(readonly stored: Stored) {}
}

/** A sentence the Backup page can show. */
export class SyncError extends Error {}

export interface Vault {
  read(): Promise<Stored | null>;
  /** The new version, or Conflict when the vault moved on from `base`. */
  write(base: number, data: string): Promise<number | Conflict>;
  /** Deletes the synced copy. */
  forget(): Promise<void>;
}

export function vault(keys: SyncKeys, server = SYNC_URL): Vault {
  const url = `${server}/v1/vaults/${keys.id}`;
  const auth = `Bearer ${keys.token}`;

  async function call(init: RequestInit): Promise<Response> {
    let res: Response;
    try {
      const headers = new Headers(init.headers);
      headers.set("authorization", auth);
      res = await fetch(url, { ...init, headers });
    } catch {
      throw new SyncError("Couldn't reach Pebble's sync server. Check your connection.");
    }
    if (res.status === 429) throw new SyncError("Syncing too often. It tries again in a few minutes.");
    if (res.status === 413) throw new SyncError("Too much to sync. Remove some words or Snippets.");
    if (res.status === 401) throw new SyncError("The sync server didn't accept this Pro key's token.");
    if (res.status >= 500) throw new SyncError("Pebble's sync server is having trouble. It tries again soon.");
    return res;
  }

  const stored = async (res: Response): Promise<Stored> => {
    const body = (await res.json()) as Partial<Stored>;
    if (typeof body.version !== "number" || typeof body.data !== "string")
      throw new SyncError("The sync server sent something Pebble doesn't understand.");
    return { version: body.version, data: body.data };
  };

  return {
    async read() {
      const res = await call({ method: "GET" });
      if (res.status === 404) return null;
      if (!res.ok) throw new SyncError(`The sync server said ${res.status}.`);
      return stored(res);
    },
    async write(base, data) {
      const res = await call({
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ base, data }),
      });
      if (res.status === 409) {
        const body = (await res.json()) as Partial<Stored>;
        const there = typeof body.version === "number" && typeof body.data === "string";
        // Without a version, the vault was deleted under us: start it again from 0.
        return new Conflict(there ? { version: body.version!, data: body.data! } : { version: 0, data: "" });
      }
      if (!res.ok) throw new SyncError(`The sync server said ${res.status}.`);
      return ((await res.json()) as { version: number }).version;
    },
    async forget() {
      const res = await call({ method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new SyncError(`The sync server said ${res.status}.`);
    },
  };
}
