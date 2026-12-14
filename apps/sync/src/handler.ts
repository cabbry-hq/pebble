/**
 * Pebble's sync server. Each Pro key has one vault: its settings, encrypted on
 * the writer's device. The server never sees the key, only what the device
 * derives from it (see packages/app/src/lib/sync/keys.ts):
 * - the vault's id, in the URL;
 * - a write token, sent as `Authorization: Bearer <token>`. The first write
 *   stores its SHA-256; every later request must bring the same token.
 *
 *   GET    /v1/vaults/:id  → 200 { version, data } | 404
 *   PUT    /v1/vaults/:id  { base, data } → 200 { version } | 409 { version, data }
 *   DELETE /v1/vaults/:id  → 204
 *
 * `base` is the version the device last read (0 for a vault it believes is
 * new). A write on top of another device's write gets 409 with what's there
 * now, so the device merges and tries again; nothing is ever overwritten.
 */

/** A vault as stored. */
export interface Vault {
  version: number;
  data: string;
  /** SHA-256 of the write token, hex. */
  auth: string;
}

/** Where vaults live: D1 in the Worker, a Map in tests. */
export interface Store {
  get(id: string): Promise<Vault | null>;
  /** False when the vault exists already. */
  create(id: string, auth: string, data: string, now: number): Promise<boolean>;
  /** False when the vault moved on from `base` (or the token doesn't match). */
  update(id: string, auth: string, base: number, data: string, now: number): Promise<boolean>;
  remove(id: string, auth: string): Promise<void>;
}

/** Cloudflare's rate limiter, or none. */
export interface Limiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** Encrypted settings, base64: Pebble's own cap is 200 KB of JSON, so this leaves headroom. */
export const MAX_DATA = 400_000;

const HEX64 = /^[0-9a-f]{64}$/;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, PUT, DELETE, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-max-age": "86400",
};

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "content-type": "application/json", "cache-control": "no-store" },
  });
}

const error = (status: number, message: string) => json(status, { error: message });

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function token(request: Request): string | null {
  const match = /^Bearer ([0-9a-f]{64})$/.exec(request.headers.get("authorization") ?? "");
  return match ? match[1] : null;
}

async function readBody(request: Request): Promise<{ base: number; data: string } | Response> {
  if (!(request.headers.get("content-type") ?? "").startsWith("application/json")) return error(415, "Send JSON.");
  const text = await request.text();
  if (text.length > MAX_DATA + 200) return error(413, "Too much to sync.");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return error(400, "That isn't JSON.");
  }
  const { base, data } = (body ?? {}) as { base?: unknown; data?: unknown };
  if (typeof base !== "number" || !Number.isSafeInteger(base) || base < 0) return error(400, "base must be a version.");
  if (typeof data !== "string" || !data || !BASE64.test(data)) return error(400, "data must be base64.");
  if (data.length > MAX_DATA) return error(413, "Too much to sync.");
  return { base, data };
}

export async function handle(request: Request, store: Store, limiter?: Limiter, now = Date.now()): Promise<Response> {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const url = new URL(request.url);
  if (url.pathname === "/" || url.pathname === "/health") return json(200, { ok: true });
  const match = /^\/v1\/vaults\/([^/]+)$/.exec(url.pathname);
  if (!match) return error(404, "Not found.");
  const id = match[1];
  if (!HEX64.test(id)) return error(404, "Not found.");
  const secret = token(request);
  if (!secret) return error(401, "Missing or malformed token.");
  if (limiter && !(await limiter.limit({ key: id })).success) return error(429, "Too many requests. Try again soon.");
  const auth = await sha256(secret);

  if (request.method === "GET") {
    const vault = await store.get(id);
    if (!vault) return error(404, "No vault yet.");
    if (vault.auth !== auth) return error(401, "Wrong token.");
    return json(200, { version: vault.version, data: vault.data });
  }

  if (request.method === "PUT") {
    const body = await readBody(request);
    if (body instanceof Response) return body;
    const done =
      body.base === 0
        ? await store.create(id, auth, body.data, now)
        : await store.update(id, auth, body.base, body.data, now);
    if (done) return json(200, { version: body.base + 1 });
    const vault = await store.get(id);
    if (vault && vault.auth !== auth) return error(401, "Wrong token.");
    if (!vault) return error(409, "The vault is gone; start again from version 0.");
    return json(409, { version: vault.version, data: vault.data });
  }

  if (request.method === "DELETE") {
    const vault = await store.get(id);
    if (vault && vault.auth !== auth) return error(401, "Wrong token.");
    if (vault) await store.remove(id, auth);
    return new Response(null, { status: 204, headers: CORS });
  }

  return error(405, "Method not allowed.");
}
