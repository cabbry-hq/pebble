import { browser } from "#imports";
import type { MarksResult } from "@/lib/marks/types";
import type { License, Provider } from "@/lib/storage";
import type { SyncState } from "@/lib/sync";
import type { Analysis } from "@/lib/words/engine";

/** One-shot requests to the background worker, and what each one answers. */
export interface Requests {
  /**
   * `lang`: the Field's or page's language, so its pack leads. `layout`: the
   * keyboard's letter rows (see `keyboardRows`), which the worker can't read.
   */
  "words:analyze": { args: { word: string; lang?: string; layout?: string[] }; result: Analysis };
  "words:learn": { args: { word: string }; result: null };
  /** Spelling and grammar Marks for a Field's text; `lang` as for words:analyze. */
  "marks:check": { args: { text: string; lang?: string }; result: MarksResult };
  "ai:status": { args: null; result: AiStatus };
  "auth:chatgpt:signIn": { args: null; result: { email?: string } };
  "auth:chatgpt:signOut": { args: null; result: null };
  "models:list": { args: { provider: Provider }; result: ModelOption[] };
  /** `path`: a settings page and its query, like "/styles?site=app.slack.com". */
  "options:open": { args: { path?: string } | null; result: null };
  "pro:buy": { args: null; result: null };
  /** Polar's customer portal: the key, the receipt and where the key is used. */
  "pro:portal": { args: null; result: null };
  "pro:activate": { args: { key: string }; result: License };
  "pro:remove": { args: null; result: null };
  "pro:refresh": { args: null; result: License };
  "lang:install": { args: { code: string }; result: null };
  "lang:remove": { args: { code: string }; result: null };
  /** Packs in use that aren't downloaded on this device (synced from another). */
  "lang:missing": { args: null; result: string[] };
  "sync:now": { args: null; result: SyncState };
}

export type AiStatus =
  | { ready: true; provider: Provider; model: string }
  | { ready: false; provider: Provider; reason: string };

export interface ModelOption {
  id: string;
  name: string;
  detail?: string;
  /** Reasoning efforts the model accepts (ChatGPT only). */
  efforts?: string[];
}

type Envelope = { [K in keyof Requests]: { type: K; args: Requests[K]["args"] } }[keyof Requests];
type Reply = { ok: true; result: unknown } | { ok: false; error: string };

export async function request<K extends keyof Requests>(
  type: K,
  args: Requests[K]["args"],
): Promise<Requests[K]["result"]> {
  const reply = (await browser.runtime.sendMessage({ type, args } as Envelope)) as Reply | undefined;
  if (!reply) throw new Error("The extension restarted. Reload the page.");
  if (!reply.ok) throw new Error(reply.error);
  return reply.result as Requests[K]["result"];
}

export type Handlers = {
  [K in keyof Requests]: (args: Requests[K]["args"]) => Promise<Requests[K]["result"]> | Requests[K]["result"];
};

/** Background side: route each request to its handler (sendResponse + `return true` keeps it async). */
export function handleRequests(handlers: Handlers) {
  browser.runtime.onMessage.addListener((message: Envelope, _sender, sendResponse) => {
    const handler = handlers[message?.type] as ((args: unknown) => unknown) | undefined;
    if (!handler) return false;
    Promise.resolve()
      .then(() => handler(message.args))
      .then(
        (result) => sendResponse({ ok: true, result } satisfies Reply),
        (error: unknown) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          } satisfies Reply),
      );
    return true;
  });
}

/** Streaming Rewrites go over a long-lived port. */
export const REWRITE_PORT = "rewrite";

/**
 * The most Target Text one request takes, so a stray Charge on a huge field
 * can't burn a quota. The Island refuses longer text rather than rewriting
 * only its start (applying that would drop the rest).
 */
export const MAX_TARGET_CHARS = 8000;

export interface RewriteRequest {
  targetText: string;
  instruction?: string;
  /** Rewrites being refined by this Instruction. */
  previous?: string[];
  /** Page title and host, to help the model match tone. */
  context?: string;
  /** The Style picked in the Composer. Unset: the site's Style, else the default. */
  styleId?: string;
  /** The site, for its Style. */
  host?: string;
}

export type RewriteEvent =
  | { type: "partial"; rewrites: string[] }
  | { type: "done"; rewrites: string[] }
  | { type: "error"; message: string; code?: "not-configured" | "auth" | "failed" };
