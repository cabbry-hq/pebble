import { listModels } from "@/lib/ai/models";
import { NotSignedInError, signIn } from "@/lib/ai/chatgpt";
import { NotConfiguredError, streamRewrites } from "@/lib/ai/rewrite";
import { aiStatus } from "@/lib/ai/status";
import {
  handleRequests,
  REWRITE_PORT,
  type RewriteEvent,
  type RewriteRequest,
} from "@/lib/messages";
import * as settings from "@/lib/storage";
import { SortedWordSet, WordEngine } from "@/lib/words/engine";

/**
 * The Candidate engine lives here, once, instead of in every tab: the word
 * lists are a few MB in memory. A content script asks per keystroke; a
 * message round trip costs about a millisecond.
 */
let engine: Promise<WordEngine> | null = null;
function wordEngine(): Promise<WordEngine> {
  engine ??= (async () => {
    const load = async (file: string) => (await fetch(browser.runtime.getURL(file as never))).text();
    const [ranked, known, personal] = await Promise.all([
      load("/words/ranked.txt"),
      load("/words/known.txt"),
      settings.personalWords.getValue(),
    ]);
    const e = new WordEngine(ranked.split("\n"), new SortedWordSet(known));
    e.setPersonalWords(personal);
    return e;
  })().catch((error: unknown) => {
    // A failed load (the worker was shutting down mid-fetch) must not stick:
    // the next keystroke tries again.
    engine = null;
    throw error;
  });
  return engine;
}

export default defineBackground(() => {
  // First install only: one card of setup questions (src/entrypoints/onboarding).
  // Never on updates or reloads; Settings has a link to run it again.
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === "install") void browser.tabs.create({ url: browser.runtime.getURL("/onboarding.html") });
  });
  // Only a loaded engine needs telling: a cold one reads the list when it loads.
  settings.personalWords.watch(async (words) => {
    if (engine) (await engine).setPersonalWords(words ?? []);
  });

  handleRequests({
    "words:analyze": async ({ word }) => (await wordEngine()).analyze(word),
    "words:learn": async ({ word }) => {
      const words = await settings.personalWords.getValue();
      if (!words.some((w) => w.toLowerCase() === word.toLowerCase())) {
        await settings.personalWords.setValue([...words, word].sort((a, b) => a.localeCompare(b)));
      }
      return null;
    },
    "ai:status": () => aiStatus(),
    "auth:chatgpt:signIn": async () => {
      const credentials = await signIn();
      await settings.provider.setValue("chatgpt");
      return { email: credentials.email };
    },
    "auth:chatgpt:signOut": async () => {
      await settings.chatgptCredentials.setValue(null);
      return null;
    },
    "models:list": ({ provider }) => listModels(provider),
    "options:open": async () => {
      await browser.runtime.openOptionsPage();
      return null;
    },
  });

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== REWRITE_PORT) return;
    let controller: AbortController | null = null;
    const send = (event: RewriteEvent) => {
      try {
        port.postMessage(event);
      } catch {
        // The tab went away mid-stream.
      }
    };
    port.onDisconnect.addListener(() => controller?.abort());
    port.onMessage.addListener(async (req: RewriteRequest) => {
      controller?.abort();
      const mine = new AbortController();
      controller = mine;
      try {
        const rewrites = await streamRewrites(
          req,
          (partial) => !mine.signal.aborted && send({ type: "partial", rewrites: partial }),
          mine.signal,
        );
        if (!mine.signal.aborted) send({ type: "done", rewrites });
      } catch (error) {
        if (mine.signal.aborted) return;
        const message = error instanceof Error ? error.message : String(error);
        const code =
          error instanceof NotConfiguredError
            ? "not-configured"
            : error instanceof NotSignedInError
              ? "auth"
              : "failed";
        send({ type: "error", message, code });
      }
    });
  });
});
