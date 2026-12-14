/**
 * Everything sync needs comes from the Pro key, so there's no account to make:
 * - `id` names the key's vault on the sync server;
 * - `token` proves a device may read and change it (the server keeps only its hash);
 * - `key` encrypts the settings before they leave the device (AES-GCM).
 * Each is HKDF-SHA-256 of the Pro key with its own label, so the server, which
 * sees the first two, can't work out the third or the Pro key itself.
 */
export interface SyncKeys {
  id: string;
  token: string;
  key: CryptoKey;
}

const SALT = new TextEncoder().encode("pebble-sync-v1");
const label = (name: string) => new TextEncoder().encode(name);

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The same key however it was pasted: Polar's keys don't depend on case or surrounding spaces. */
const normalize = (licence: string) => licence.trim().toUpperCase();

export async function deriveKeys(licence: string): Promise<SyncKeys> {
  const base = await crypto.subtle.importKey("raw", label(normalize(licence)), "HKDF", false, [
    "deriveBits",
    "deriveKey",
  ]);
  const bits = (name: string) =>
    crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: SALT, info: label(name) }, base, 256);
  const [id, token, key] = await Promise.all([
    bits("vault id"),
    bits("write token"),
    crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: SALT, info: label("settings key") },
      base,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    ),
  ]);
  return { id: hex(id), token: hex(token), key };
}

const toBase64 = (bytes: Uint8Array) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** Encrypts `plain` for the vault: base64 of a fresh 12-byte IV, then the ciphertext. Bound to the vault's id. */
export async function seal(keys: SyncKeys, plain: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: label(keys.id) },
    keys.key,
    new TextEncoder().encode(plain),
  );
  const out = new Uint8Array(12 + sealed.byteLength);
  out.set(iv);
  out.set(new Uint8Array(sealed), 12);
  return toBase64(out);
}

/** The text `seal` encrypted. Throws when it was sealed with another key or changed on the way. */
export async function open(keys: SyncKeys, data: string): Promise<string> {
  const bytes = fromBase64(data);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: bytes.subarray(0, 12), additionalData: label(keys.id) },
    keys.key,
    bytes.subarray(12),
  );
  return new TextDecoder().decode(plain);
}
