import type { LanguageModel } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as settings from "@/lib/storage";
import { failingModel, httpError, streamingModel, textParts } from "@/test/mock-model";
import { useNodeHost } from "@/test/node-host";
import { NotSignedInError } from "./chatgpt";
import { streamRewrites } from "./rewrite";

// The provider hands back whichever mock model a test queues; nothing reaches a real one.
const models: LanguageModel[] = [];
vi.mock("@openai-oauth/ai-sdk", () => ({ createOpenAIOAuth: () => () => models.shift() }));
const refreshes = vi.hoisted(() => ({ count: 0, fail: false }));
vi.mock("./chatgpt", async (real) => ({
  ...(await real<typeof import("./chatgpt")>()),
  chatgptTransport: () => ({}),
  freshCredentials: async (force?: boolean) => {
    if (!force) return {};
    refreshes.count++;
    if (refreshes.fail) throw new (await import("./chatgpt")).NotSignedInError("Your ChatGPT sign-in expired.");
    return {};
  },
}));

const req = { targetText: "Their is a problem." };
const rewrite = () => streamRewrites(req, () => {}, new AbortController().signal);

beforeEach(async () => {
  useNodeHost();
  models.length = 0;
  refreshes.count = 0;
  refreshes.fail = false;
  await settings.provider.setValue("chatgpt");
  await settings.chatgptCredentials.setValue({ accessToken: "a", refreshToken: "r", accountId: "acc" });
});

describe("streamRewrites with ChatGPT", () => {
  it("refreshes the sign-in once after a 401, then succeeds", async () => {
    models.push(failingModel(httpError(401)), streamingModel(textParts('{"rewrites":["There is a problem."]}')));
    expect(await rewrite()).toEqual(["There is a problem."]);
    expect(refreshes.count).toBe(1);
  });

  it("asks for a new sign-in when the refresh is refused", async () => {
    refreshes.fail = true;
    models.push(failingModel(httpError(401)));
    await expect(rewrite()).rejects.toBeInstanceOf(NotSignedInError);
  });

  it("asks for a new sign-in when a fresh token is refused too", async () => {
    models.push(failingModel(httpError(401)), failingModel(httpError(401)));
    await expect(rewrite()).rejects.toBeInstanceOf(NotSignedInError);
    expect(refreshes.count).toBe(1);
  });

  it("doesn't refresh for other failures", async () => {
    models.push(failingModel(httpError(429)));
    await expect(rewrite()).rejects.toThrow("Rate limited. Try again in a moment.");
    expect(refreshes.count).toBe(0);
  });
});
