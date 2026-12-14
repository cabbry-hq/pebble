import { handle, type Limiter, type Store, type Vault } from "./handler.ts";

/** The parts of Cloudflare's D1 binding this Worker uses. */
interface D1Result {
  meta: { changes: number };
}
interface D1Statement {
  bind(...values: unknown[]): D1Statement;
  first<T>(): Promise<T | null>;
  run(): Promise<D1Result>;
}
interface D1Database {
  prepare(sql: string): D1Statement;
}

export interface Env {
  DB: D1Database;
  LIMIT?: Limiter;
}

export function d1Store(db: D1Database): Store {
  return {
    get: (id) => db.prepare("SELECT version, data, auth FROM vaults WHERE id = ?").bind(id).first<Vault>(),
    async create(id, auth, data, now) {
      const result = await db
        .prepare(
          "INSERT INTO vaults (id, auth, version, data, updated_at) VALUES (?, ?, 1, ?, ?) ON CONFLICT (id) DO NOTHING",
        )
        .bind(id, auth, data, now)
        .run();
      return result.meta.changes === 1;
    },
    async update(id, auth, base, data, now) {
      const result = await db
        .prepare(
          "UPDATE vaults SET data = ?, version = version + 1, updated_at = ? WHERE id = ? AND auth = ? AND version = ?",
        )
        .bind(data, now, id, auth, base)
        .run();
      return result.meta.changes === 1;
    },
    async remove(id, auth) {
      await db.prepare("DELETE FROM vaults WHERE id = ? AND auth = ?").bind(id, auth).run();
    },
  };
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await handle(request, d1Store(env.DB), env.LIMIT);
    } catch (error) {
      console.error("sync:", error);
      // With CORS, so the device reads "try later" rather than a network failure.
      return new Response(JSON.stringify({ error: "The sync server had a problem. Try again soon." }), {
        status: 500,
        headers: { "access-control-allow-origin": "*", "content-type": "application/json" },
      });
    }
  },
};
