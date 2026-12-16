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

/** How long a Rewrite may go quiet, and how long it may take in all. */
export interface RewriteLimits {
  /** Until the model's first chunk (reasoning counts): a model that thinks first is slow to start. */
  firstChunkMs: number;
  /** Between one chunk and the next, once it has started. */
  chunkMs: number;
  totalMs: number;
}

export const LIMITS: RewriteLimits = { firstChunkMs: 90_000, chunkMs: 30_000, totalMs: 180_000 };

export class RewriteTimeoutError extends Error {
  constructor() {
    super("The model stopped answering. Try again.");
    this.name = "RewriteTimeoutError";
  }
}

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
  limits?: RewriteLimits;
}

const cleaned = (list: unknown[] | undefined): string[] =>
  (list ?? []).filter((r): r is string => typeof r === "string" && r.trim().length > 0).slice(0, MAX_REWRITES);

/**
 * Streams one request's Rewrites. Throws what actually went wrong: the
 * provider's APICallError, a TypeError for a network failure, a
 * RewriteTimeoutError, a NoRewritesError. The SDK itself reports any of them
 * only as "No output generated", so the first error the stream carried is kept
 * and thrown in its place.
 */
export async function streamRewriteOutput(opts: RewriteStream): Promise<string[]> {
  const limits = opts.limits ?? LIMITS;
  const own = new AbortController();
  const stopWith = () => own.abort(opts.signal.reason);
  if (opts.signal.aborted) stopWith();
  else opts.signal.addEventListener("abort", stopWith, { once: true });

  let timedOut = false;
  const timeOut = () => {
    timedOut = true;
    own.abort(new RewriteTimeoutError());
  };
  const total = setTimeout(timeOut, limits.totalMs);
  let idle = setTimeout(timeOut, limits.firstChunkMs);
  const alive = () => {
    clearTimeout(idle);
    idle = setTimeout(timeOut, limits.chunkMs);
  };

  let streamError: unknown;
  try {
    const result = streamText({
      model: opts.model,
      system: opts.system,
      prompt: opts.prompt,
      output: Output.object({ schema }),
      providerOptions: opts.providerOptions,
      abortSignal: own.signal,
      maxRetries: 1,
      onChunk: alive,
      onError: ({ error }) => {
        streamError ??= error;
      },
    });
    for await (const partial of result.partialOutputStream) {
      alive();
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
    if (timedOut) throw new RewriteTimeoutError();
    throw streamError ?? error;
  } finally {
    clearTimeout(total);
    clearTimeout(idle);
    opts.signal.removeEventListener("abort", stopWith);
  }
}

/** The HTTP status behind a failed request, if it got that far. */
export function statusOf(error: unknown): number | undefined {
  if (RetryError.isInstance(error)) return statusOf(error.lastError);
  return APICallError.isInstance(error) ? error.statusCode : undefined;
}

/**
 * No answer at all. With no network (the system knows), say so plainly; with
 * one, the model's host or the way to it is down.
 */
export function unreachable(): Error {
  // Not every place this runs has one (Node, in tests), or says.
  const online = (globalThis.navigator as { onLine?: boolean } | undefined)?.onLine;
  if (online === false) return new Error("You're offline. Rewrites need the internet.");
  return new Error("Can't reach the model. Check your connection.");
}

/** A short reason the writer can act on, for any error a Rewrite can end in. */
export function friendlyError(error: unknown): Error {
  if (RetryError.isInstance(error)) return friendlyError(error.lastError);
  if (APICallError.isInstance(error)) {
    const status = error.statusCode;
    if (status === 401 || status === 403) return new Error("The model refused the key or sign-in.");
    if (status === 429) return new Error("Rate limited. Try again in a moment.");
    if (status && status >= 500) return new Error("The model is having trouble. Try again.");
    if (status === undefined) return unreachable();
    const detail = error.message.split("\n")[0];
    return new Error(detail.length > 120 ? `${detail.slice(0, 117)}…` : detail);
  }
  if (error instanceof TypeError) return unreachable();
  return error instanceof Error ? error : new Error(String(error));
}
