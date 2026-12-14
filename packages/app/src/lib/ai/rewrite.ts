import { createOpenAIOAuth } from "@openai-oauth/ai-sdk";
import { createOpenRouter } from "@openrouter/ai-sdk-provider";
import type { JSONValue, LanguageModel } from "ai";
import { MAX_TARGET_CHARS, type RewriteRequest } from "@/lib/messages";
import { FREE_LIMITS } from "@/lib/pro/plan";
import * as settings from "@/lib/storage";
import { chatgptTransport, freshCredentials, NotSignedInError } from "./chatgpt";
import { aiStatus } from "./status";
import { friendlyError, MAX_REWRITES, statusOf, streamRewriteOutput } from "./stream";

export class NotConfiguredError extends Error {}

async function resolveModel(): Promise<{
  model: LanguageModel;
  providerOptions: Record<string, Record<string, JSONValue>>;
}> {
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
  const [apiKey, effort] = await Promise.all([settings.openrouterKey.getValue(), settings.openrouterEffort.getValue()]);
  return {
    model: createOpenRouter({ apiKey: apiKey!, appName: "Pebble" }).chat(status.model),
    // Sent as is in the request body. A model that takes no effort ignores it.
    providerOptions: { openrouter: { reasoning: { effort } } },
  };
}

/**
 * The Style for a request: the one picked in the Composer, else the site's
 * own (Pro), else the default.
 */
export async function styleFor(req: Pick<RewriteRequest, "styleId" | "host">): Promise<settings.Style> {
  const [all, fallbackId, perSite, license] = await Promise.all([
    settings.styles.getValue(),
    settings.defaultStyleId.getValue(),
    settings.siteStyles.getValue(),
    settings.license.getValue(),
  ]);
  const site = license.paid && req.host ? perSite[req.host] : undefined;
  // Free: the first Styles only, as the Composer offers them.
  const usable = license.paid ? all : all.slice(0, FREE_LIMITS.styles);
  const find = (id: string | undefined) => (id ? usable.find((s) => s.id === id) : undefined);
  return (
    find(req.styleId) ??
    find(site) ??
    find(fallbackId) ??
    usable[0] ?? { id: settings.DEFAULT_STYLE_ID, name: "Default", prompt: settings.DEFAULT_SYSTEM_PROMPT }
  );
}

function buildPrompt(req: RewriteRequest): string {
  // The Island never sends more; this guards the quota against anything else.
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
  const system = `${(await styleFor(req)).prompt}

Return between 1 and ${MAX_REWRITES} rewrites. Only return more than one when they are genuinely different; a short or simple text usually needs one. Each one replaces the whole text, so never include notes, labels or quotes around it.`;
  try {
    return await streamRewriteOutput({ model, providerOptions, system, prompt: buildPrompt(req), signal, onPartial });
  } catch (error) {
    if (signal.aborted) throw error;
    if (statusOf(error) === 401 && (await settings.provider.getValue()) === "chatgpt") {
      // The token was revoked or rotated elsewhere. Refresh once (a refused
      // refresh throws NotSignedInError); refused again, the sign-in is gone.
      if (!retried) {
        await freshCredentials(true);
        return streamRewrites(req, onPartial, signal, true);
      }
      throw new NotSignedInError("ChatGPT refused your sign-in. Sign in again.");
    }
    throw friendlyError(error);
  }
}
