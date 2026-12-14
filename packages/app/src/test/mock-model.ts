/** Language models for unit tests (the AI SDK's own mock): never a real provider. */
import { APICallError } from "ai";
import { convertArrayToReadableStream, MockLanguageModelV4 } from "ai/test";

type StreamOf<T> = T extends ReadableStream<infer P> ? P : never;
/** One part of a model's stream, as the SDK's mock model sends it. */
export type Part = StreamOf<Awaited<ReturnType<MockLanguageModelV4["doStream"]>>["stream"]>;

const finish: Part = {
  type: "finish",
  finishReason: { unified: "stop", raw: "stop" },
  usage: {
    inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 1, text: 1, reasoning: undefined },
  },
};

/** The stream parts of a model writing `json` in `pieces`, with `extra` parts after it. */
export function textParts(json: string, extra: Part[] = []): Part[] {
  return [
    { type: "stream-start", warnings: [] },
    { type: "text-start", id: "1" },
    { type: "text-delta", id: "1", delta: json },
    ...extra,
    { type: "text-end", id: "1" },
    finish,
  ];
}

/** A model that streams `parts`, `delayMs` apart. */
export function streamingModel(parts: Part[], delayMs = 0) {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => ({
      stream: delayMs
        ? new ReadableStream({
            async start(controller) {
              for (const part of parts) {
                await new Promise((r) => setTimeout(r, delayMs));
                if (abortSignal?.aborted) return controller.error(abortSignal.reason);
                controller.enqueue(part);
              }
              controller.close();
            },
          })
        : convertArrayToReadableStream(parts),
    }),
  });
}

/** A model whose stream never sends anything, until aborted. */
export function stalledModel() {
  return new MockLanguageModelV4({
    doStream: async ({ abortSignal }) => ({
      stream: new ReadableStream({
        start(controller) {
          abortSignal?.addEventListener("abort", () => controller.error(abortSignal.reason));
        },
      }),
    }),
  });
}

/** A model whose request fails with `error`. */
export function failingModel(error: unknown) {
  return new MockLanguageModelV4({
    doStream: async () => {
      throw error;
    },
  });
}

export const httpError = (statusCode: number, message = `HTTP ${statusCode}`) =>
  new APICallError({
    message,
    url: "https://model.test/v1",
    requestBodyValues: {},
    statusCode,
    isRetryable: false,
  });
