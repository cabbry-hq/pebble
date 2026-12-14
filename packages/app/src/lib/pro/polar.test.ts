import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const ORG = "6d1c2f3a-4b5c-4d6e-8f70-1a2b3c4d5e6f";
const KEY = "PEBBLE-1234-ABCD";
const granted = { status: "granted", display_key: "****-ABCD", expires_at: null };

/** Polar's answers, by endpoint, as status and body. */
type Answers = Record<string, { status: number; body?: unknown } | "offline">;

let calls: { path: string; body: Record<string, unknown> }[] = [];
function polar(answers: Answers) {
  calls = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = url.split("/license-keys/")[1];
    calls.push({ path, body: JSON.parse(init.body as string) });
    const a = answers[path];
    if (!a || a === "offline") throw new TypeError("Failed to fetch");
    return new Response(a.body === undefined ? null : JSON.stringify(a.body), { status: a.status });
  });
}

const load = () => import("./polar");

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv("WXT_POLAR_ORG_ID", ORG);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("activate", () => {
  it("takes a place on a key with a browser limit", async () => {
    polar({ activate: { status: 200, body: { id: "act-1", license_key: granted } } });
    const { activate } = await load();
    expect(await activate(KEY, "Pebble in Chrome on Linux")).toEqual({
      displayKey: "****-ABCD",
      expiresAt: null,
      activationId: "act-1",
    });
    expect(calls[0].body).toEqual({ key: KEY, label: "Pebble in Chrome on Linux", organization_id: ORG });
  });

  it("only validates a key without a browser limit", async () => {
    polar({
      activate: { status: 403, body: { error: "NotPermitted", detail: "License key does not support activations." } },
      validate: { status: 200, body: { ...granted, limit_activations: null } },
    });
    const { activate } = await load();
    expect((await activate(KEY, "x")).activationId).toBeNull();
    expect(calls.map((c) => c.path)).toEqual(["activate", "validate"]);
    expect(calls[1].body).toEqual({ key: KEY, organization_id: ORG });
  });

  // Polar's validate checks an activation only when one is named, so a full key still validates.
  it("says when every place on the key is taken, though the key itself validates", async () => {
    polar({
      activate: {
        status: 403,
        body: { error: "NotPermitted", detail: "License key activation limit already reached" },
      },
      validate: { status: 200, body: { ...granted, limit_activations: 3 } },
    });
    const { activate } = await load();
    await expect(activate(KEY, "x")).rejects.toThrow(/as many browsers as it allows/);
  });

  it("says a refunded key can't be used, when activating it", async () => {
    polar({
      activate: { status: 403, body: { error: "NotPermitted", detail: "License key is no longer active." } },
      validate: { status: 404, body: { error: "ResourceNotFound" } },
    });
    const { activate } = await load();
    await expect(activate(KEY, "x")).rejects.toThrow(/can't be used any more/);
  });

  it("says a mistyped key wasn't found", async () => {
    polar({ activate: { status: 404, body: { error: "ResourceNotFound" } } });
    const { activate } = await load();
    await expect(activate("nope", "x")).rejects.toThrow(/wasn't found/);
  });

  it("refuses an expired key", async () => {
    polar({
      activate: { status: 200, body: { id: "a", license_key: { ...granted, expires_at: "2020-01-01T00:00:00Z" } } },
    });
    const { activate } = await load();
    await expect(activate(KEY, "x")).rejects.toThrow(/expired/);
  });

  it("tells being offline apart from a bad key", async () => {
    polar({ activate: "offline" });
    const { activate, Offline } = await load();
    await expect(activate(KEY, "x")).rejects.toBeInstanceOf(Offline);
  });

  it("asks nothing when the build has no Polar organization", async () => {
    vi.stubEnv("WXT_POLAR_ORG_ID", "");
    polar({});
    const { activate } = await load();
    await expect(activate(KEY, "x")).rejects.toThrow(/isn't set up/);
    expect(calls).toEqual([]);
  });
});

describe("validate", () => {
  it("sends this browser's place on the key", async () => {
    polar({ validate: { status: 200, body: granted } });
    const { validate } = await load();
    expect(await validate(KEY, "act-1")).toEqual({ displayKey: "****-ABCD", expiresAt: null });
    expect(calls[0].body).toEqual({ key: KEY, activation_id: "act-1", organization_id: ORG });
  });

  it("is null for a key with a limit but no place of this install's on it", async () => {
    polar({ validate: { status: 200, body: { ...granted, limit_activations: 3 } } });
    const { validate } = await load();
    expect(await validate(KEY, null)).toBeNull();
    expect(await validate(KEY, "act-1")).toEqual({ displayKey: "****-ABCD", expiresAt: null });
  });

  it("is null for a revoked key, and throws Offline when Polar is down", async () => {
    polar({ validate: { status: 200, body: { ...granted, status: "revoked" } } });
    const { validate, Offline } = await load();
    expect(await validate(KEY, null)).toBeNull();
    polar({ validate: { status: 503 } });
    await expect(validate(KEY, null)).rejects.toBeInstanceOf(Offline);
  });
});
