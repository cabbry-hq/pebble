import { describe, expect, it } from "vitest";
import { handle, MAX_DATA, sha256, type Store, type Vault } from "./handler.ts";

function memoryStore(): Store & { rows: Map<string, Vault> } {
  const rows = new Map<string, Vault>();
  return {
    rows,
    get: async (id) => rows.get(id) ?? null,
    async create(id, auth, data) {
      if (rows.has(id)) return false;
      rows.set(id, { version: 1, data, auth });
      return true;
    },
    async update(id, auth, base, data) {
      const row = rows.get(id);
      if (!row || row.auth !== auth || row.version !== base) return false;
      rows.set(id, { version: base + 1, data, auth });
      return true;
    },
    async remove(id, auth) {
      if (rows.get(id)?.auth === auth) rows.delete(id);
    },
  };
}

const ID = "a".repeat(64);
const TOKEN = "b".repeat(64);
const OTHER = "c".repeat(64);
const url = `https://sync.test/v1/vaults/${ID}`;

const get = (token = TOKEN) => new Request(url, { headers: { authorization: `Bearer ${token}` } });
const put = (base: number, data: string, token = TOKEN) =>
  new Request(url, {
    method: "PUT",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ base, data }),
  });

describe("sync server", () => {
  it("creates a vault, then reads it back", async () => {
    const store = memoryStore();
    expect(await (await handle(get(), store)).json()).toEqual({ error: "No vault yet." });
    const created = await handle(put(0, "AAAA"), store);
    expect(created.status).toBe(200);
    expect(await created.json()).toEqual({ version: 1 });
    expect(store.rows.get(ID)?.auth).toBe(await sha256(TOKEN));
    const read = await handle(get(), store);
    expect(await read.json()).toEqual({ version: 1, data: "AAAA" });
  });

  it("refuses a write on top of another device's, and says what's there", async () => {
    const store = memoryStore();
    await handle(put(0, "AAAA"), store);
    await handle(put(1, "BBBB"), store);
    const late = await handle(put(1, "CCCC"), store);
    expect(late.status).toBe(409);
    expect(await late.json()).toEqual({ version: 2, data: "BBBB" });
    // Two devices both creating: the second hears about the first.
    const again = await handle(put(0, "DDDD"), store);
    expect(again.status).toBe(409);
  });

  it("keeps out a token that isn't the vault's", async () => {
    const store = memoryStore();
    await handle(put(0, "AAAA"), store);
    expect((await handle(get(OTHER), store)).status).toBe(401);
    expect((await handle(put(1, "BBBB", OTHER), store)).status).toBe(401);
    const del = new Request(url, { method: "DELETE", headers: { authorization: `Bearer ${OTHER}` } });
    expect((await handle(del, store)).status).toBe(401);
    expect(store.rows.get(ID)?.data).toBe("AAAA");
  });

  it("deletes a vault for its own token", async () => {
    const store = memoryStore();
    await handle(put(0, "AAAA"), store);
    const del = new Request(url, { method: "DELETE", headers: { authorization: `Bearer ${TOKEN}` } });
    expect((await handle(del, store)).status).toBe(204);
    expect(store.rows.size).toBe(0);
  });

  it("checks what it's sent", async () => {
    const store = memoryStore();
    expect((await handle(new Request(url), store)).status).toBe(401);
    expect(
      (await handle(new Request("https://sync.test/v1/vaults/nope", { headers: get().headers }), store)).status,
    ).toBe(404);
    expect((await handle(put(0, "not base64!"), store)).status).toBe(400);
    expect((await handle(put(-1, "AAAA"), store)).status).toBe(400);
    expect((await handle(put(0, "A".repeat(MAX_DATA + 4)), store)).status).toBe(413);
    expect(store.rows.size).toBe(0);
  });

  it("answers the browser's CORS check and limits busy vaults", async () => {
    const store = memoryStore();
    const pre = await handle(new Request(url, { method: "OPTIONS" }), store);
    expect(pre.status).toBe(204);
    expect(pre.headers.get("access-control-allow-headers")).toContain("authorization");
    const busy = { limit: async () => ({ success: false }) };
    expect((await handle(get(), store, busy)).status).toBe(429);
  });
});
