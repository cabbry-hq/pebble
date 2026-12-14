import { describe, expect, it } from "vitest";
import { failingModel, httpError, stalledModel, streamingModel, textParts } from "@/test/mock-model";
import { friendlyError, NoRewritesError, streamRewriteOutput } from "./stream";

const run = (model: Parameters<typeof streamRewriteOutput>[0]["model"]) => {
  const partials: string[][] = [];
  const done = streamRewriteOutput({
    model,
    system: "s",
    prompt: "p",
    signal: new AbortController().signal,
    onPartial: (r) => partials.push(r),
  });
  return { done, partials };
};

/** What the writer reads when `model` fails. */
const shown = async (model: Parameters<typeof run>[0]) => {
  const error = await run(model).done.then(
    () => null,
    (e: unknown) => e,
  );
  return friendlyError(error).message;
};

describe("streamRewriteOutput", () => {
  it("returns the Rewrites", async () => {
    const { done, partials } = run(streamingModel(textParts('{"rewrites":["One.","Two."]}')));
    expect(await done).toEqual(["One.", "Two."]);
    expect(partials.at(-1)).toEqual(["One.", "Two."]);
  });

  it("keeps the first three when the model writes more, partials included", async () => {
    const { done, partials } = run(streamingModel(textParts('{"rewrites":["a","b","c","d"]}')));
    expect(await done).toEqual(["a", "b", "c"]);
    expect(partials.every((p) => p.length <= 3)).toBe(true);
  });

  it("says so when the model returns none", async () => {
    await expect(run(streamingModel(textParts('{"rewrites":[]}'))).done).rejects.toBeInstanceOf(NoRewritesError);
    await expect(run(streamingModel(textParts('{"rewrites":["  "]}'))).done).rejects.toBeInstanceOf(NoRewritesError);
  });

  it("throws the provider's error, not the SDK's 'No output generated'", async () => {
    const error = await run(failingModel(httpError(401))).done.catch((e: unknown) => e);
    expect(error).toMatchObject({ statusCode: 401 });
  });

  it("gives each failure its own message", async () => {
    expect(await shown(failingModel(httpError(401)))).toBe("The model refused the key or sign-in.");
    expect(await shown(failingModel(httpError(429)))).toBe("Rate limited. Try again in a moment.");
    expect(await shown(failingModel(httpError(503)))).toBe("The model is having trouble. Try again.");
    expect(await shown(failingModel(new TypeError("Failed to fetch")))).toBe(
      "Can't reach the model. Check your connection.",
    );
  });

  it("reports an error the stream carries after it started", async () => {
    const midway = textParts('{"rewrites":["a", "b', [{ type: "error", error: httpError(500) }]);
    const { done, partials } = run(streamingModel(midway));
    expect(friendlyError(await done.catch((e: unknown) => e)).message).toBe("The model is having trouble. Try again.");
    expect(partials.length).toBeGreaterThan(0);
  });

  it("stops quietly when the caller aborts", async () => {
    const stop = new AbortController();
    const done = streamRewriteOutput({
      model: stalledModel(),
      system: "s",
      prompt: "p",
      signal: stop.signal,
      onPartial: () => {},
    });
    stop.abort();
    const error = await done.catch((e: unknown) => e);
    expect(error).toBeDefined();
  });
});
