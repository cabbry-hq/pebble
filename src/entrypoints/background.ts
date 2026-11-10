import { NotSignedInError, signIn } from "@/lib/ai/chatgpt";
import { listModels } from "@/lib/ai/models";
import { NotConfiguredError, streamRewrites } from "@/lib/ai/rewrite";
import { aiStatus } from "@/lib/ai/status";
import { checkText } from "@/lib/marks/check";
import { englishVariant } from "@/lib/marks/dialect";
import { grammarMarks } from "@/lib/marks/grammar";
import { mergeGrammar, modelMarks } from "@/lib/marks/model";
import { handleRequests, REWRITE_PORT, type RewriteEvent, type RewriteRequest } from "@/lib/messages";
import { openPayment, openRestore, refreshLicense, startLicense } from "@/lib/pro/license";
import * as settings from "@/lib/storage";
import { startSync, syncNow } from "@/lib/sync";
import { analyzeAcross, type LanguageEngine } from "@/lib/words/across";
import { setKeyboardLayout, SortedWordSet, WordEngine } from "@/lib/words/engine";
import { packForLang } from "@/lib/words/languages";
import { installPack, loadPack, removePack } from "@/lib/words/packs";

/**
 * The Candidate engines live here, once, instead of in every tab: the word
 * lists are a few MB in memory. A content script asks per keystroke; a
 * message round trip costs about a millisecond.
 */
let english: Promise<WordEngine> | null = null;
function englishEngine(): Promise<WordEngine> {
  english ??= (async () => {
    const load = async (file: string) => (await fetch(browser.runtime.getURL(file as never))).text();
    const [ranked, known, seen] = await Promise.all(["ranked", "known", "seen"].map((l) => load(`/words/${l}.txt`)));
    return new WordEngine(ranked.split("\n"), new SortedWordSet(known), { seen: new SortedWordSet(seen) });
  })().catch((error: unknown) => {
    // A failed load (the worker was shutting down mid-fetch) must not stick:
    // the next keystroke tries again.
    english = null;
    throw error;
  });
  return english;
}

/** Downloaded packs, loaded on first use. Pro only: without it, English alone. */
const packs = new Map<string, Promise<WordEngine | null>>();
let personal: string[] | null = null;
/** Which Personal Word List each engine has, so it's handed over only when it changes. */
const gotPersonal = new WeakMap<WordEngine, string[]>();

async function engines(): Promise<LanguageEngine[]> {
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
}

export default defineBackground(() => {
  // Neither may stop the rest of the worker (the word engine, rewrites) from starting.
  for (const start of [startLicense, startSync]) {
    try {
      start();
    } catch (error) {
      console.error(`Pebble: ${start.name} failed`, error);
    }
  }

  // First install only: one card of setup questions (src/entrypoints/onboarding).
  // Never on updates or reloads; Settings has a link to run it again.
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === "install") void browser.tabs.create({ url: browser.runtime.getURL("/onboarding.html") });
    if (reason === "update") void settings.migrateSystemPrompt();
  });
  settings.personalWords.watch((words) => {
    personal = words ?? [];
  });
  // A pack removed here or on another device: forget its engine.
  settings.languages.watch((codes) => {
    for (const code of packs.keys()) if (!(codes ?? []).includes(code)) packs.delete(code);
  });

  handleRequests({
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
      const [list, grammar, model, variant] = await Promise.all([
        engines(),
        settings.grammarEnabled.getValue(),
        settings.grammarModelEnabled.getValue(),
        settings.englishVariant.getValue(),
      ]);
      const english = englishVariant(variant, lang, browser.i18n.getUILanguage());
      const check = async (t: string, code: string) => {
        // Spanish has no rules engine: the model is its only grammar check.
        if (code === "es") return model ? modelMarks(t, "es") : [];
        if (code !== "en") return [];
        if (!model) return grammarMarks(t, english);
        const [rules, learned] = await Promise.all([grammarMarks(t, english), modelMarks(t, "en")]);
        return mergeGrammar(rules, learned);
      };
      return checkText(text, lang, {
        engines: list,
        detect: (t) => browser.i18n.detectLanguage(t),
        grammar: grammar ? check : undefined,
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
      const credentials = await signIn();
      await settings.provider.setValue("chatgpt");
      return { email: credentials.email };
    },
    "auth:chatgpt:signOut": async () => {
      await settings.chatgptCredentials.setValue(null);
      return null;
    },
    "models:list": ({ provider }) => listModels(provider),
    "options:open": async (args) => {
      if (args?.path) await browser.tabs.create({ url: browser.runtime.getURL(`/options.html#${args.path}` as never) });
      else await browser.runtime.openOptionsPage();
      return null;
    },
    "pro:buy": async () => {
      await openPayment();
      return null;
    },
    "pro:restore": async () => {
      await openRestore();
      return null;
    },
    "pro:refresh": () => refreshLicense(),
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
    "sync:now": () => syncNow(),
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
