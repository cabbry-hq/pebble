import { NotSignedInError, signIn, type CatchRedirect } from "@/lib/ai/chatgpt";
import { listModels } from "@/lib/ai/models";
import { NotConfiguredError, streamRewrites } from "@/lib/ai/rewrite";
import { aiStatus } from "@/lib/ai/status";
import { host } from "@/lib/host";
import { checkText } from "@/lib/marks/check";
import { englishVariant } from "@/lib/marks/dialect";
import { grammarMarks } from "@/lib/marks/grammar";
import { wordsDetection, type Detection } from "@/lib/marks/language";
import type { Handlers, RewriteEvent, RewriteRequest } from "@/lib/messages";
import { activateKey, openCheckout, openPortal, refreshLicense, removeKey } from "@/lib/pro/license";
import * as settings from "@/lib/storage";
import type { SyncState } from "@/lib/sync-state";
import { analyzeAcross, type LanguageEngine } from "@/lib/words/across";
import { setKeyboardLayout, SortedWordSet, WordEngine } from "@/lib/words/engine";
import { packForLang } from "@/lib/words/languages";
import { installPack, loadPack, removePack } from "@/lib/words/packs";

/** What answering requests needs from the platform, beyond the host. */
export interface ServicePlatform {
  /** ChatGPT sign-in: a tab the extension watches, a port the desktop app listens on. */
  catchRedirect: CatchRedirect;
  /** Settings at `path` ("/styles?site=…"), or where they last were. */
  openSettings(path: string | undefined): Promise<void>;
  /** The interface language ("en-GB"), the last fallback for which English. */
  uiLanguage(): string;
  /** The platform's own language detector; absent where there's none (desktop), which judges by the word lists. */
  detectLanguage?: (text: string) => Promise<Detection>;
  /** Chrome sync; absent where there's none (desktop). */
  syncNow?: () => Promise<SyncState>;
}

/**
 * The engines, once per worker or window: the word lists are a few MB in
 * memory. In the extension they live in the background, and a content script
 * asks per keystroke (a message round trip costs about a millisecond); on
 * desktop they live in the Island window.
 */
export function createServices(platform: ServicePlatform): Handlers {
  let english: Promise<WordEngine> | null = null;
  const englishEngine = (): Promise<WordEngine> => {
    english ??= (async () => {
      const load = async (file: string) => (await fetch(host().assetUrl(file))).text();
      const [ranked, known, seen] = await Promise.all(["ranked", "known", "seen"].map((l) => load(`/words/${l}.txt`)));
      return new WordEngine(ranked.split("\n"), new SortedWordSet(known), { seen: new SortedWordSet(seen) });
    })().catch((error: unknown) => {
      // A failed load (the worker was shutting down mid-fetch) must not stick:
      // the next keystroke tries again.
      english = null;
      throw error;
    });
    return english;
  };

  /** Downloaded packs, loaded on first use. Pro only: without it, English alone. */
  const packs = new Map<string, Promise<WordEngine | null>>();
  let personal: string[] | null = null;
  /** Which Personal Word List each engine has, so it's handed over only when it changes. */
  const gotPersonal = new WeakMap<WordEngine, string[]>();

  settings.personalWords.watch((words) => {
    personal = words ?? [];
  });
  // A pack removed here or on another device: forget its engine.
  settings.languages.watch((codes) => {
    for (const code of packs.keys()) if (!(codes ?? []).includes(code)) packs.delete(code);
  });

  const engines = async (): Promise<LanguageEngine[]> => {
    personal ??= await settings.personalWords.getValue();
    const list: LanguageEngine[] = [{ code: "en", engine: await englishEngine() }];
    const [codes, license] = await Promise.all([settings.languages.getValue(), settings.license.getValue()]);
    if (license.paid) {
      for (const code of codes) {
        if (!packs.has(code))
          packs.set(
            code,
            loadPack(code).catch(() => null),
          );
        const engine = await packs.get(code)!;
        if (engine) list.push({ code, engine });
      }
    }
    for (const { engine } of list) {
      if (gotPersonal.get(engine) === personal) continue;
      engine.setPersonalWords(personal);
      gotPersonal.set(engine, personal);
    }
    return list;
  };

  return {
    "words:analyze": async ({ word, lang, layout }) => {
      // Kept for the spelling Marks' Candidates too: the last layout a tab reported.
      if (layout) setKeyboardLayout(layout);
      const list = await engines();
      const primary =
        packForLang(
          lang,
          list.map((e) => e.code),
        ) ?? "en";
      return analyzeAcross(word, list, primary);
    },
    "marks:check": async ({ text, lang }) => {
      const [list, grammar, variant] = await Promise.all([
        engines(),
        settings.grammarEnabled.getValue(),
        settings.englishVariant.getValue(),
      ]);
      const english = englishVariant(variant, lang, platform.uiLanguage());
      return checkText(text, lang, {
        engines: list,
        detect: async (t) => (platform.detectLanguage ? platform.detectLanguage(t) : wordsDetection(t, list)),
        // Grammar is English only, by Harper's rules; other languages get spelling.
        grammar: grammar ? async (t, code) => (code === "en" ? grammarMarks(t, english) : []) : undefined,
      });
    },
    "words:learn": async ({ word }) => {
      const words = await settings.personalWords.getValue();
      if (!words.some((w) => w.toLowerCase() === word.toLowerCase())) {
        await settings.personalWords.setValue([...words, word].sort((a, b) => a.localeCompare(b)));
      }
      return null;
    },
    "ai:status": () => aiStatus(),
    "auth:chatgpt:signIn": async () => {
      const credentials = await signIn(platform.catchRedirect);
      await settings.provider.setValue("chatgpt");
      return { email: credentials.email };
    },
    "auth:chatgpt:signOut": async () => {
      await settings.chatgptCredentials.setValue(null);
      return null;
    },
    "models:list": ({ provider }) => listModels(provider),
    "options:open": async (args) => {
      await platform.openSettings(args?.path);
      return null;
    },
    "pro:buy": async () => {
      await openCheckout();
      return null;
    },
    "pro:portal": async () => {
      await openPortal();
      return null;
    },
    "pro:activate": ({ key }) => activateKey(key),
    "pro:remove": async () => {
      await removeKey();
      return null;
    },
    "pro:refresh": () => refreshLicense(true),
    "lang:install": async ({ code }) => {
      if (!(await settings.license.getValue()).paid) throw new Error("Languages come with Pebble Pro.");
      await installPack(code);
      packs.delete(code);
      const codes = await settings.languages.getValue();
      if (!codes.includes(code)) await settings.languages.setValue([...codes, code]);
      return null;
    },
    "lang:remove": async ({ code }) => {
      await settings.languages.setValue((await settings.languages.getValue()).filter((c) => c !== code));
      packs.delete(code);
      await removePack(code);
      return null;
    },
    "lang:missing": async () => {
      const codes = await settings.languages.getValue();
      const loaded = await Promise.all(codes.map(async (c) => [c, await loadPack(c)] as const));
      return loaded.filter(([, e]) => !e).map(([c]) => c);
    },
    "sync:now": () => {
      if (!platform.syncNow) throw new Error("Sync is part of Pebble’s browser extension.");
      return platform.syncNow();
    },
  };
}

/**
 * Stream Rewrites for `req` into `send`: partials, then one done or error.
 * Stops quietly once `signal` aborts.
 */
export async function runRewrite(
  req: RewriteRequest,
  send: (event: RewriteEvent) => void,
  signal: AbortSignal,
): Promise<void> {
  try {
    const rewrites = await streamRewrites(
      req,
      (partial) => !signal.aborted && send({ type: "partial", rewrites: partial }),
      signal,
    );
    if (!signal.aborted) send({ type: "done", rewrites });
  } catch (error) {
    if (signal.aborted) return;
    const message = error instanceof Error ? error.message : String(error);
    const code =
      error instanceof NotConfiguredError ? "not-configured" : error instanceof NotSignedInError ? "auth" : "failed";
    send({ type: "error", message, code });
  }
}
