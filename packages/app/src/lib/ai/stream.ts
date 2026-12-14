import { APICallError, Output, RetryError, streamText, type JSONValue, type LanguageModel } from "ai";
import { z } from "zod";

/** The most Rewrites a request returns. The model may return fewer. */
export const MAX_REWRITES = 3;

/**
 * Lenient on purpose: the SDK checks the schema only once the stream has
 * ended, after the partials were shown, so a model that writes a fourth
 * Rewrite (or none) would fail a request the writer already watched succeed.
 * The count is enforced here instead: extras are cut, none is an error.
 */
const schema = z.object({
  rewrites: z.array(z.string()).describe(`1 to ${MAX_REWRITES} alternatives, each replacing the whole text.`),
});

export class NoRewritesError extends Error {
  constructor() {
    super("The model returned no rewrites. Charge again.");
    this.name = "NoRewritesError";
  }
}

export interface RewriteStream {
  model: LanguageModel;
  providerOptions?: Record<string, Record<string, JSONValue>>;
  system: string;
  prompt: string;
  signal: AbortSignal;
  /** The growing list (the last entry may still be mid-sentence). */
  onPartial: (rewrites: string[]) => void;
}

const cleaned = (list: unknown[] | undefined): string[] =>
  (list ?? []).filter((r): r is string => typeof r === "string" && r.trim().length > 0).slice(0, MAX_REWRITES);

/**
 * Streams one request's Rewrites. Throws what actually went wrong: the
 * provider's APICallError, a TypeError for a network failure, a
 * NoRewritesError. The SDK itself reports any of them
 * only as "No output generated", so the first error the stream carried is kept
 * and thrown in its place.
 */
export async function streamRewriteOutput(opts: RewriteStream): Promise<string[]> {
  let streamError: unknown;
  try {
    const result = streamText({
      model: opts.model,
      system: opts.system,
      prompt: opts.prompt,
      output: Output.object({ schema }),
      providerOptions: opts.providerOptions,
      abortSignal: opts.signal,
      maxRetries: 1,
      onError: ({ error }) => {
        streamError ??= error;
      },
    });
    for await (const partial of result.partialOutputStream) {
      const rewrites = cleaned(partial?.rewrites);
      if (rewrites.length) opts.onPartial(rewrites);
    }
    const final = cleaned((await result.output).rewrites);
    // A stream can end "fine" after an error part; what it carried wins.
    if (streamError !== undefined) throw streamError;
    if (!final.length) throw new NoRewritesError();
    return final;
  } catch (error) {
    if (opts.signal.aborted) throw error;
    throw streamError ?? error;
  }
}

/** The HTTP status behind a failed request, if it got that far. */
export function statusOf(error: unknown): number | undefined {
  if (RetryError.isInstance(error)) return statusOf(error.lastError);
  return APICallError.isInstance(error) ? error.statusCode : undefined;
}

/** A short reason the writer can act on, for any error a Rewrite can end in. */
export function friendlyError(error: unknown): Error {
  if (RetryError.isInstance(error)) return friendlyError(error.lastError);
  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    if (status === 401 || status === 403) return new Error("The model refused the key or sign-in.");
    if (status === 429) return new Error("Rate limited. Try again in a moment.");
    if (status && status >= 500) return new Error("The model is having trouble. Try again.");
    if (status === undefined) return new Error("Can't reach the model. Check your connection.");
    const detail = error.message.split("\n")[0];
    return new Error(detail.length > 120 ? `${detail.slice(0, 117)}…` : detail);
  }
  if (error instanceof TypeError) return new Error("Can't reach the model. Check your connection.");
  return error instanceof Error ? error : new Error(String(error));
}
