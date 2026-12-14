/**
 * Polar (polar.sh) sells Pebble Pro and is the seller of record: it takes the
 * payment, sends the receipt and handles sales tax. The buyer gets a license
 * key by email and pastes it into Pebble. Polar's license-key endpoints need
 * no secret, so Pebble checks the key itself, with no server of its own.
 *
 * Set in `.env` (see `.env.example`), read at build time:
 * - WXT_POLAR_ORG_ID: the organization's id, from Polar's settings.
 * - WXT_POLAR_CHECKOUT_URL: the Pro product's checkout link.
 * - WXT_POLAR_PORTAL_URL: the customer portal, where buyers find their key and receipt.
 * - WXT_POLAR_API: only to test against https://sandbox-api.polar.sh.
 */
const env = import.meta.env as Record<string, string | undefined>;
const API = env.WXT_POLAR_API || "https://api.polar.sh";
const ORG_ID = env.WXT_POLAR_ORG_ID ?? "";
export const CHECKOUT_URL = env.WXT_POLAR_CHECKOUT_URL ?? "";
export const PORTAL_URL = env.WXT_POLAR_PORTAL_URL ?? "";

/** What the writer sees when a key can't be used, in place of Polar's own wording. */
export class KeyError extends Error {}

/** Polar couldn't be reached, or had a problem of its own: the last answer stands. */
export class Offline extends Error {}

export interface GrantedKey {
  displayKey: string;
  expiresAt: string | null;
}

type Body = {
  status?: string;
  display_key?: string;
  expires_at?: string | null;
  /** How many places (browsers, computers) the key unlocks; null or 0 when it has no limit. */
  limit_activations?: number | null;
  detail?: unknown;
};

async function post(path: string, body: Record<string, unknown>): Promise<{ status: number; json: Body }> {
  if (!ORG_ID) throw new KeyError("Pebble Pro isn't set up in this build.");
  let res: Response;
  try {
    res = await fetch(`${API}/v1/customer-portal/license-keys/${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...body, organization_id: ORG_ID }),
    });
  } catch {
    throw new Offline("Couldn't reach Polar. Check your connection and try again.");
  }
  if (res.status >= 500 || res.status === 429) throw new Offline("Polar isn't answering right now. Try again soon.");
  const json = (await res.json().catch(() => ({}))) as Body;
  return { status: res.status, json };
}

const live = (k: Body) => k.status === "granted" && (!k.expires_at || Date.parse(k.expires_at) > Date.now());
const granted = (k: Body): GrantedKey => ({ displayKey: k.display_key ?? "", expiresAt: k.expires_at ?? null });

/** Polar's answer for the key when it can be used, else null (unknown, revoked, expired). */
async function check(key: string, activationId: string | null): Promise<Body | null> {
  const { status, json } = await post("validate", activationId ? { key, activation_id: activationId } : { key });
  return status === 200 && live(json) ? json : null;
}

/**
 * The key's current state: granted, or null when Polar says it can't be used (unknown, revoked,
 * expired). A key with an activation limit counts only with this install's place on it: one used
 * without (as Pebble once allowed when the key was full) is paste-again, and takes a place then.
 */
export async function validate(key: string, activationId: string | null): Promise<GrantedKey | null> {
  const json = await check(key, activationId);
  return json && (activationId || !json.limit_activations) ? granted(json) : null;
}

/**
 * Uses the key on this browser. A key whose product limits how many browsers
 * it unlocks gets an activation; one without limits is only validated.
 */
export async function activate(key: string, label: string): Promise<GrantedKey & { activationId: string | null }> {
  const { status, json } = await post("activate", { key, label });
  if (status === 200) {
    const body = json as { id: string; license_key: Body };
    if (live(body.license_key)) return { ...granted(body.license_key), activationId: body.id };
    throw new KeyError("This key has expired.");
  }
  if (status === 404 || status === 422) throw new KeyError("That key wasn't found. Check it against Polar's email.");
  if (status === 403) {
    // Keys without an activation limit can't be activated, only validated. Polar validates a key
    // with a limit too when no activation is named, so the 403 of a full key must not pass here:
    // only a key whose limit_activations is unset is used without a place of its own.
    const plain = await check(key, null);
    if (plain && !plain.limit_activations) return { ...granted(plain), activationId: null };
    if (plain)
      throw new KeyError("This key is in use on as many browsers as it allows. Remove it from one, then try again.");
    throw new KeyError("This key can't be used any more. It may have been refunded or turned off.");
  }
  throw new KeyError("Polar didn't accept that key. Try again in a moment.");
}

/** Frees this browser's place on the key. Best effort: the key is forgotten here either way. */
export async function deactivate(key: string, activationId: string): Promise<void> {
  await post("deactivate", { key, activation_id: activationId }).catch(() => {});
}
