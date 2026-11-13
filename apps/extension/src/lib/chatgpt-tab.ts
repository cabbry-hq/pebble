import { browser } from "#imports";
import { CALLBACK, type CatchRedirect } from "@/lib/ai/chatgpt";
import { stayAwake } from "./awake";

const SIGN_IN_TIMEOUT_MS = 10 * 60_000;

/**
 * ChatGPT sign-in in a tab: nothing listens on CALLBACK, so the tab is watched
 * until it navigates there, then closed, and the tab that asked comes back.
 */
export const catchRedirectInTab: CatchRedirect = async (authorizationUrl) => {
  const opener = await browser.tabs.query({ active: true, currentWindow: true });
  const tab = await browser.tabs.create({ url: authorizationUrl });
  // Signing in takes longer than the background is left running with nothing to do.
  const rest = stayAwake();

  const redirect = await new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Sign-in took too long. Try again."));
    }, SIGN_IN_TIMEOUT_MS);
    const onUpdated = (tabId: number, change: { url?: string }) => {
      if (tabId !== tab.id || !change.url?.startsWith(CALLBACK)) return;
      cleanup();
      resolve(change.url);
    };
    const onRemoved = (tabId: number) => {
      if (tabId !== tab.id) return;
      cleanup();
      reject(new Error("The sign-in tab was closed before signing in finished."));
    };
    const cleanup = () => {
      rest();
      clearTimeout(timer);
      browser.tabs.onUpdated.removeListener(onUpdated);
      browser.tabs.onRemoved.removeListener(onRemoved);
    };
    browser.tabs.onUpdated.addListener(onUpdated);
    browser.tabs.onRemoved.addListener(onRemoved);
  });

  if (tab.id !== undefined) void browser.tabs.remove(tab.id).catch(() => {});
  const back = opener[0];
  if (back?.id !== undefined) void browser.tabs.update(back.id, { active: true }).catch(() => {});
  return redirect;
};
