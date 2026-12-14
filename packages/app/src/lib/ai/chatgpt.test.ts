import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { chatgptCredentials, type ChatgptCredentials } from "@/lib/storage";
import { useNodeHost } from "@/test/node-host";
import { freshCredentials, NotSignedInError } from "./chatgpt";

const signedIn: ChatgptCredentials = {
  accessToken: "a1",
  refreshToken: "r1",
  accountId: "acc",
  expiresAt: Date.now() + 3_600_000,
};

/** What OpenAI's token endpoint answers, by the refresh token it's sent. */
let answer: (refreshToken: string) => Promise<Response>;
let calls: string[];
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const tokensFor = (n: number) => json(200, { access_token: `a${n}`, refresh_token: `r${n}`, expires_in: 3600 });

beforeEach(async () => {
  useNodeHost();
  calls = [];
  vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
    const { refresh_token } = JSON.parse(init.body as string) as { refresh_token: string };
    calls.push(refresh_token);
    return answer(refresh_token);
  });
  await chatgptCredentials.setValue(signedIn);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe("refreshing the ChatGPT sign-in", () => {
  it("stores the new tokens", async () => {
    answer = async () => tokensFor(2);
    expect(await freshCredentials(true)).toMatchObject({ accessToken: "a2", refreshToken: "r2", accountId: "acc" });
    expect(await chatgptCredentials.getValue()).toMatchObject({ refreshToken: "r2" });
  });

  it("ends the sign-in when OpenAI turns the refresh token down", async () => {
    answer = async () => json(400, { error: "invalid_grant" });
    await expect(freshCredentials(true)).rejects.toBeInstanceOf(NotSignedInError);
  });

  it("keeps the sign-in when OpenAI has trouble or the network is down", async () => {
    for (const fail of [() => Promise.resolve(json(503, {})), () => Promise.reject(new TypeError("Failed to fetch"))]) {
      answer = fail;
      const error = await freshCredentials(true).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(NotSignedInError);
      expect((error as Error).message).toMatch(/connection/);
      expect(await chatgptCredentials.getValue()).toMatchObject({ refreshToken: "r1" });
    }
  });

  it("keeps using a token that hasn't run out when an early refresh can't reach OpenAI", async () => {
    await chatgptCredentials.setValue({ ...signedIn, expiresAt: Date.now() + 60_000 });
    answer = () => Promise.reject(new TypeError("Failed to fetch"));
    expect(await freshCredentials()).toMatchObject({ accessToken: "a1" });
  });
});

/** The refresh code as a second window loads it: its own module state, the same storage. */
async function anotherWindow(): Promise<typeof import("./chatgpt")> {
  const shared = useNodeHost.current!;
  vi.resetModules();
  (await import("@/lib/host")).setHost(shared);
  return import("./chatgpt");
}

describe("refreshing from two windows at once", () => {
  /** OpenAI rotates: r1 is good once, then turned down (as a reuse would be). */
  const rotating = () => {
    let used = false;
    answer = async (token) => {
      await new Promise((r) => setTimeout(r, token === "r1" && !used ? 20 : 40));
      if (token !== "r1" || used) return json(400, { error: "invalid_grant" });
      used = true;
      return tokensFor(2);
    };
  };

  it("refreshes once, and both windows get the new tokens", async () => {
    rotating();
    const [a, b] = [await anotherWindow(), await anotherWindow()];
    const got = await Promise.all([a.freshCredentials(true), b.freshCredentials(true)]);
    expect(got.map((c) => c.accessToken)).toEqual(["a2", "a2"]);
    expect(calls).toEqual(["r1"]);
  });

  it("takes the other window's tokens when its own refresh lost the race", async () => {
    vi.stubGlobal("navigator", {}); // no Web Locks
    rotating();
    const [a, b] = [await anotherWindow(), await anotherWindow()];
    const got = await Promise.all([a.freshCredentials(true), b.freshCredentials(true)]);
    expect(got.map((c) => c.accessToken)).toEqual(["a2", "a2"]);
    expect(calls).toEqual(["r1", "r1"]);
  });
});
