import { sw, wait } from "./harness.mjs";

// The model stubbed in the background (an OpenRouter reply), so a Rewrite can
// be asked for and picked on any page without an account. The same stub as
// the editors step's.

/** Answers every OpenRouter request in the background with `rewrites`. */
export const stubModel = (rewrites) =>
  sw.evaluate(async (rewrites) => {
    self.realFetch ??= self.fetch;
    self.fetch = async (url, init) => {
      const href = url instanceof Request ? url.url : url.toString();
      if (!href.includes("openrouter.ai")) return self.realFetch(url, init);
      const chunk = (delta, finish) =>
        `data: ${JSON.stringify({ id: "stub", object: "chat.completion.chunk", created: 0, model: "stub/model", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
      const body = `${chunk({ role: "assistant", content: JSON.stringify({ rewrites }) }, null)}${chunk({}, "stop")}data: [DONE]\n\n`;
      return new Response(body, { headers: { "content-type": "text/event-stream" } });
    };
    await chrome.storage.local.set({
      provider: "openrouter",
      openrouterKey: "sk-stub",
      openrouterModel: "stub/model",
      writingMode: "replace",
    });
  }, rewrites);

export const unstubModel = () =>
  sw.evaluate(async () => {
    if (self.realFetch) self.fetch = self.realFetch;
    await chrome.storage.local.remove(["openrouterKey", "openrouterModel"]);
    await chrome.storage.local.set({ provider: "chatgpt", writingMode: "replace" });
  });

/** Charge on the focused Field (hold Alt), wait for the Rewrites, and pick the first. */
export async function chargeAndPick(site, label) {
  await site.page.keyboard.press("Escape");
  await wait(150);
  await site.page.keyboard.down("Alt");
  await wait(1300);
  await site.page.keyboard.up("Alt");
  const listed = await site.until(async () => (await site.island())?.includes("to refine"), 12000);
  if (!listed) throw new Error(`${label}: the Rewrites never showed (${await site.island()})`);
  await wait(300);
  await site.page.keyboard.press("1");
  await wait(1500);
}
