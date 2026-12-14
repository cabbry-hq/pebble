import "~/lib/use-chrome";
import { browser } from "#imports";
import type { RewriteRequest } from "@/lib/messages";
import { startLicense } from "@/lib/pro/license";
import { createServices, runRewrite } from "@/lib/services";
import * as settings from "@/lib/storage";
import { stayAwake } from "~/lib/awake";
import { catchRedirectInTab } from "~/lib/chatgpt-tab";
import { REWRITE_PORT } from "~/lib/chrome-host";
import { answerTabHost } from "~/lib/here";
import { handleRequests } from "~/lib/messaging";
import { startSync, syncNow } from "~/lib/sync";

export default defineBackground(() => {
  // Neither may stop the rest of the worker (the word engine, rewrites) from starting.
  for (const start of [startLicense, startSync]) {
    try {
      start();
    } catch (error) {
      console.error(`Pebble: ${start.name} failed`, error);
    }
  }

  // First install only: one card of setup questions (packages/app/src/onboarding).
  // Never on updates or reloads; Settings has a link to run it again.
  browser.runtime.onInstalled.addListener(({ reason }) => {
    if (reason === "install") void browser.tabs.create({ url: browser.runtime.getURL("/onboarding.html") });
    if (reason === "update") void settings.migrateSystemPrompt();
  });

  answerTabHost();
  handleRequests(
    createServices({
      catchRedirect: catchRedirectInTab,
      async openSettings(path) {
        if (path) await browser.tabs.create({ url: browser.runtime.getURL(`/options.html#${path}` as never) });
        else await browser.runtime.openOptionsPage();
      },
      uiLanguage: () => browser.i18n.getUILanguage(),
      detectLanguage: (text) => browser.i18n.detectLanguage(text),
      syncNow,
    }),
  );

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== REWRITE_PORT) return;
    let controller: AbortController | null = null;
    port.onDisconnect.addListener(() => controller?.abort());
    port.onMessage.addListener((req: RewriteRequest) => {
      controller?.abort();
      const mine = new AbortController();
      controller = mine;
      // A model can think longer before its first word than the background is left running.
      const rest = stayAwake();
      void runRewrite(
        req,
        (event) => {
          try {
            port.postMessage(event);
          } catch {
            // The tab went away mid-stream.
          }
        },
        mine.signal,
      ).finally(rest);
    });
  });
});
