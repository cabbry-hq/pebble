import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SHOTS, ctx, sw, extId, log, page, island, tabCycle, shot, wait, want } from "../harness.mjs";

// Steps: ai, pages.

if (want("ai")) {
  const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
  await sw.evaluate(
    (t) =>
      chrome.storage.local.set({
        provider: "chatgpt",
        chatgptCredentials: {
          accessToken: t.access_token,
          refreshToken: t.refresh_token,
          idToken: t.id_token,
          accountId: t.account_id,
        },
      }),
    auth,
  );
  await page.reload();
  log("== Charge → Rewrites");
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("i relly want to go their tommorow but i dont no if i can make it", { delay: 5 });
  await page.keyboard.press("Escape");
  await page.keyboard.down("Alt");
  await wait(300);
  log("charging:", await island());
  await shot("06-charging");
  await wait(700);
  log("fired:", await island());
  await shot("07-working");
  await page.keyboard.up("Alt");
  for (let i = 0; i < 40; i++) {
    await wait(300);
    const s = await island();
    if (i === 8) await shot("08-streaming");
    if (s?.text.includes("to refine")) break;
  }
  log("rewrites:", await island());
  await shot("09-rewrites");
  await tabCycle("ai", "ta");
  await page.keyboard.press("ArrowDown");
  await wait(250);
  await shot("10-rewrites-highlight");
  await page.keyboard.press("2");
  await wait(300);
  log("textarea now:", JSON.stringify(await page.inputValue("#ta")));
  await page.keyboard.press("Escape"); // a number closes the list; this Esc finds it gone
  await wait(200);

  log("== Tap → Composer");
  await page.keyboard.down("Alt");
  await wait(150);
  await page.keyboard.up("Alt");
  await wait(400);
  log("composer:", await island());
  await shot("11-composer");
  await page.keyboard.type("make it sound excited", { delay: 15 });
  await shot("12-composer-typed");
  await page.keyboard.press("Enter");
  for (let i = 0; i < 40; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  log("rewrites:", await island());
  await shot("13-instructed");
  log("== Alt over Rewrites opens the Composer (no new request)");
  await page.keyboard.press("Escape");
  await wait(200);
  await page.keyboard.down("Alt");
  await wait(1000);
  await page.keyboard.up("Alt");
  for (let i = 0; i < 50; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  await page.keyboard.down("Alt");
  await wait(150);
  log("alt over rewrites:", (await island())?.text.slice(0, 60));
  await page.keyboard.up("Alt");
  await page.keyboard.press("Escape");
  await wait(200);
  log("== typing over Rewrites refines");
  await page.keyboard.type("shorter", { delay: 20 });
  await wait(300);
  log("composer:", await island());
  await shot("14-refine");
  await page.keyboard.press("Escape");
  await wait(300);
  log("after esc:", await island(), "focused:", await page.evaluate(() => document.activeElement?.id));
}

if (want("pages")) {
  for (const theme of ["light", "dark"]) {
    await sw.evaluate((t) => chrome.storage.local.set({ theme: t }), theme);
    const opts = await ctx.newPage();
    await opts.setViewportSize({ width: 1100, height: 820 });
    for (const id of ["general", "ai", "keyboard", "words"]) {
      await opts.goto(`chrome-extension://${extId}/options.html#/${id}`);
      await wait(900);
      log(`options ${id}:`, await opts.title(), "|", await opts.locator("h1").innerText());
      await opts.screenshot({ path: path.join(SHOTS, `20-options-${id}-${theme}.png`), fullPage: true });
    }
    await sw.evaluate(() =>
      chrome.storage.local.set({
        personalWords: [
          "Anthropic",
          "Bengali",
          "Dhaka",
          "Injamul",
          "Kubernetes",
          "Motion",
          "Nodeterm",
          "shadcn",
          "Tailwind",
          "Udvash",
          "WXT",
          "Zod",
          "Vercel",
        ],
      }),
    );
    await opts.goto(`chrome-extension://${extId}/options.html#/words`);
    await wait(700);
    await opts.screenshot({ path: path.join(SHOTS, `20-options-words-filled-${theme}.png`), fullPage: true });
    if (theme === "light") {
      // Router: URL state, old links, bad links.
      const at = async (hash) => {
        await opts.goto(`chrome-extension://${extId}/options.html${hash}`);
        await wait(500);
        return { url: new URL(opts.url()).hash, h1: await opts.locator("h1").innerText() };
      };
      await opts.evaluate(() => (location.hash = "ai"));
      await wait(500);
      log("router legacy #ai, open tab:", { url: new URL(opts.url()).hash, h1: await opts.locator("h1").innerText() });
      await opts.goto("about:blank");
      log("router legacy #keyboard, fresh load:", await at("#keyboard"));
      log("router root:", await at(""));
      log("router not found:", await at("#/nope"));
      log("router bad search:", await at("#/general?focus=nonsense"));
      await at("#/words?q=dha");
      log(
        "router ?q=dha shows:",
        await opts.locator("ul li").allInnerTexts(),
        "filter:",
        await opts.locator('input[placeholder="Filter"]').inputValue(),
      );
      await opts.locator('input[placeholder="Filter"]').fill("ka");
      await wait(300);
      log("router typing a filter writes:", new URL(opts.url()).hash);
      await at("#/general?focus=rewrites");
      log(
        "router focus=rewrites focused:",
        await opts.evaluate(() => document.activeElement?.getAttribute("role") ?? document.activeElement?.tagName),
      );
      await opts.screenshot({ path: path.join(SHOTS, `20-options-general-focus.png`) });
    }
    await sw.evaluate(() => chrome.storage.local.set({ personalWords: [] }));
    await opts.close();
    const pop = await ctx.newPage();
    await pop.setViewportSize({ width: 340, height: 480 });
    await pop.goto(`chrome-extension://${extId}/popup.html`);
    await wait(800);
    await pop.screenshot({ path: path.join(SHOTS, `21-popup-${theme}.png`) });
    await pop.close();
  }
  await sw.evaluate(() => chrome.storage.local.set({ theme: "system" }));
}
