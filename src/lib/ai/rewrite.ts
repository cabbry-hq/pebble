import { createOpenAIOAuth } from "@openai-oauth/ai-sdk";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import { APICallError, Output, streamText, type LanguageModel } from "ai";
import { z } from "zod";
import type { AiStatus, RewriteRequest } from "@/lib/messages";
import * as settings from "@/lib/storage";
import { chatgptTransport, freshCredentials, NotSignedInError } from "./chatgpt";

/** The most Rewrites a request returns. The model may return fewer. */
export const MAX_REWRITES = 3;
/** Longer Target Text is cut, so a stray Charge on a huge field can't burn a quota. */
export const MAX_TARGET_CHARS = 8000;

const schema = z.object({
  rewrites: z
    .array(z.string())
    .min(1)
    .max(MAX_REWRITES)
    .describe(`1 to ${MAX_REWRITES} alternatives, each replacing the whole text.`),
});

export class NotConfiguredError extends Error {}

export async function aiStatus(): Promise<AiStatus> {
  const provider = await settings.provider.getValue();
  if (provider === "chatgpt") {
    const creds = await settings.chatgptCredentials.getValue();
    if (!creds) return { ready: false, provider, reason: "Sign in with ChatGPT" };
    return { ready: true, provider, model: await settings.chatgptModel.getValue() };
  }
  const [key, model] = await Promise.all([
    settings.openrouterKey.getValue(),
    settings.openrouterModel.getValue(),
  ]);
  if (!key) return { ready: false, provider, reason: "Add an OpenRouter key" };
  if (!model) return { ready: false, provider, reason: "Pick an OpenRouter model" };
  return { ready: true, provider, model };
}

async function resolveModel(): Promise<{ model: LanguageModel; providerOptions: Record<string, Record<string, string | boolean>> }> {
  const status = await aiStatus();
  if (!status.ready) throw new NotConfiguredError(status.reason);
  if (status.provider === "chatgpt") {
    await freshCredentials();
    return {
      model: createOpenAIOAuth(chatgptTransport())(status.model),
      providerOptions: {
        openai: {
          // Codex is stateless: earlier output is never stored server-side.
          store: false,
          // The AI SDK's OpenAI adapter predates gpt-6 names and would silently drop
          // the effort as "not a reasoning model".
          forceReasoning: true,
          reasoningEffort: await settings.chatgptEffort.getValue(),
        },
      },
    };
  }
  const apiKey = (await settings.openrouterKey.getValue())!;
  return {
    model: createOpenRouter({ apiKey, appName: "Dyslexia" }).chat(status.model),
    providerOptions: {},
  };
}

function buildPrompt(req: RewriteRequest): string {
  const text = req.targetText.slice(0, MAX_TARGET_CHARS);
  const parts = text.trim()
    ? [`Text to rewrite:\n<text>\n${text}\n</text>`]
    : ["The text box is empty. Write new text for it, as the writer's instruction asks, in their voice."];
  if (req.previous?.length) {
    parts.push(
      `Earlier rewrites the writer wants changed:\n${req.previous
        .map((r, i) => `<rewrite n="${i + 1}">\n${r}\n</rewrite>`)
        .join("\n")}`,
    );
  }
  if (req.instruction?.trim()) parts.push(`The writer's instruction for this request: ${req.instruction.trim()}`);
  if (req.context) parts.push(`Where they are writing: ${req.context}`);
  return parts.join("\n\n");
}

/**
 * Streams Rewrites for one request. `onPartial` gets the growing list (the
 * last entry may still be mid-sentence). Throws NotConfiguredError,
 * NotSignedInError, or a plain Error with a short reason.
 */
export async function streamRewrites(
  req: RewriteRequest,
  onPartial: (rewrites: string[]) => void,
  signal: AbortSignal,
  retried = false,
): Promise<string[]> {
  const { model, providerOptions } = await resolveModel();
  const system = `${await settings.systemPrompt.getValue()}

Return between 1 and ${MAX_REWRITES} rewrites. Only return more than one when they are genuinely different; a short or simple text usually needs one. Each one replaces the whole text, so never include notes, labels or quotes around it.`;
  try {
    const result = streamText({
      model,
      system,
      prompt: buildPrompt(req),
      output: Output.object({ schema }),
      providerOptions,
      abortSignal: signal,
      maxRetries: 1,
    });
    for await (const partial of result.partialOutputStream) {
      const rewrites = (partial?.rewrites ?? []).filter((r): r is string => typeof r === "string" && r.length > 0);
      if (rewrites.length) onPartial(rewrites);
    }
    const final = await result.output;
    return final.rewrites.filter((r) => r.trim().length > 0).slice(0, MAX_REWRITES);
  } catch (error) {
    if (signal.aborted) throw error;
    // A 401 mid-session: the token was revoked or rotated elsewhere. Refresh once.
    if (!retried && APICallError.isInstance(error) && error.statusCode === 401 && model) {
      if ((await settings.provider.getValue()) === "chatgpt") {
        await freshCredentials(true);
        return streamRewrites(req, onPartial, signal, true);
      }
    }
    throw friendlyError(error);
  }
}

function friendlyError(error: unknown): Error {
  if (error instanceof NotSignedInError || error instanceof NotConfiguredError) return error;
  if (APICallError.isInstance(error)) {
    if (error.statusCode === 401 || error.statusCode === 403) return new Error("The model refused the key or sign-in.");
    if (error.statusCode === 429) return new Error("Rate limited. Try again in a moment.");
    if (error.statusCode && error.statusCode >= 500) return new Error("The model is having trouble. Try again.");
    const detail = error.message.split("\n")[0];
    return new Error(detail.length > 120 ? `${detail.slice(0, 117)}…` : detail);
  }
  if (error instanceof TypeError) return new Error("Can't reach the model. Check your connection.");
  return error instanceof Error ? error : new Error(String(error));
}
