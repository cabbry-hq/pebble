import path from "node:path";
import { ctx, extId, log, SHOTS, sw, wait, want } from "../harness.mjs";

// Steps: skipsignin.

if (want("skipsignin")) {
  // Continuing from the rewrites step with ChatGPT picked but not signed in asks
  // first; the safe answer stays, and skipping still moves on.
  await sw.evaluate(() =>
    chrome.storage.local.set({ rewritesEnabled: true, provider: "chatgpt", chatgptCredentials: null }),
  );
  const tab = await ctx.newPage();
  await tab.goto(`chrome-extension://${extId}/onboarding.html`);
  await tab.getByRole("button", { name: "Get started" }).click();
  await tab.getByRole("heading", { name: "Where should rewrites come from?" }).waitFor();
  const dialog = tab.getByRole("dialog");
  const heading = () => tab.locator("main h1").first().innerText();

  // Continue → the question; Enter takes the focused "Sign in first" and stays.
  await tab.getByRole("button", { name: /^Continue/ }).click();
  await dialog.waitFor();
  await wait(250);
  await tab.screenshot({ path: path.join(SHOTS, "60-skip-signin.png") });
  const focused = await tab.evaluate(() => document.activeElement?.textContent);
  await tab.keyboard.press("Enter");
  await dialog.waitFor({ state: "hidden" });
  await wait(250);
  const afterStay = await heading();
  const landed = await tab.evaluate(() => document.activeElement?.textContent);

  // Enter on the page asks too; a digit inside the dialog doesn't change the answer.
  await tab.locator("main h1").first().click();
  await tab.keyboard.press("Enter");
  await dialog.waitFor();
  await tab.keyboard.press("3");
  const stillChatgpt = await tab.locator("[role=radio]", { hasText: "ChatGPT" }).getAttribute("aria-checked");
  await tab.getByRole("button", { name: "Skip for now" }).click();
  await dialog.waitFor({ state: "hidden" });
  await wait(300);
  const afterSkip = await heading();

  // "Not now" needs nothing finished: no question.
  await tab.getByRole("button", { name: "Back" }).click();
  await tab.getByRole("heading", { name: "Where should rewrites come from?" }).waitFor();
  await tab.getByRole("radio", { name: /Not now/ }).click();
  await tab.getByRole("button", { name: /^Continue/ }).click();
  await wait(300);
  const offAsked = await dialog.isVisible();
  const afterOff = await heading();

  log(
    `skipsignin: focus "${focused}"; stay → "${afterStay}", focus "${landed}"; digit kept ChatGPT: ${stillChatgpt};`,
    `skip → "${afterSkip}"; Not now asked: ${offAsked} → "${afterOff}"`,
  );
  await tab.close();
  await sw.evaluate(() => chrome.storage.local.set({ rewritesEnabled: true }));
  if (focused !== "Sign in first") throw new Error("skipsignin: the safe answer should have focus");
  if (afterStay !== "Where should rewrites come from?") throw new Error("skipsignin: staying should stay");
  if (landed !== "Sign in with ChatGPT") throw new Error("skipsignin: staying should land on the sign-in button");
  if (stillChatgpt !== "true") throw new Error("skipsignin: a digit in the dialog changed the answer");
  if (afterSkip === "Where should rewrites come from?") throw new Error("skipsignin: skipping should move on");
  if (offAsked || afterOff === "Where should rewrites come from?")
    throw new Error("skipsignin: Not now should continue without asking");
}
