import { BENCH, ctx, sw, extId, log, page, shot, wait, want } from "../harness.mjs";

// Steps: popup, tips.

if (want("popup")) {
  // The popup on the test page: On/Off for the site, and (Pro) its own Style.
  const pageTab = await sw.evaluate(
    async (bench) => (await chrome.tabs.query({})).find((t) => t.url?.startsWith(bench)),
    BENCH,
  );
  await sw.evaluate(() =>
    chrome.storage.local.set({
      disabledSites: [],
      license: { paid: false },
      siteStyles: {},
      styles: [
        { id: "default", name: "Default", prompt: "Fix grammar" },
        { id: "casual", name: "Casual", prompt: "Keep it casual" },
      ],
    }),
  );
  const open = async () => {
    const pop = await ctx.newPage();
    await pop.setViewportSize({ width: 340, height: 600 });
    await pop.addInitScript((t) => {
      const q = chrome.tabs.query;
      chrome.tabs.query = async (o) => (o && o.active ? [t] : q(o));
      // The popup closes itself after opening settings; a test page stays.
      window.close = () => {};
    }, pageTab);
    await pop.goto(`chrome-extension://${extId}/popup.html`);
    await pop.waitForSelector("main");
    await wait(300);
    return pop;
  };
  const stored = (k) => sw.evaluate(async (k) => (await chrome.storage.local.get(k))[k], k);
  const expect = (label, got, want) => {
    log(`popup ${label}:`, JSON.stringify(got));
    if (JSON.stringify(got) !== JSON.stringify(want))
      throw new Error(`popup ${label}: expected ${JSON.stringify(want)}`);
  };

  let pop = await open();
  expect("host", await pop.locator("#site-label").innerText(), "localhost");
  await pop.getByRole("tab", { name: "Off" }).click();
  await wait(200);
  expect("Off writes the site", await stored("disabledSites"), ["localhost"]);
  await pop.getByRole("tab", { name: "On" }).click();
  await wait(200);
  expect("On clears it", await stored("disabledSites"), []);
  // Free: no select, a Pro mark instead.
  expect("free has no Style select", await pop.getByRole("combobox").count(), 0);
  // The Pro row opens the upgrade sheet right in the popup, and Close comes back.
  await pop.getByRole("button", { name: /Pebble Pro/ }).click();
  await wait(200);
  expect("Pro row opens the sheet", await pop.getByRole("button", { name: /Get Pebble Pro/ }).count(), 1);
  await pop.getByRole("button", { name: "Close" }).click();
  await wait(200);
  expect("Close goes back", await pop.locator("#site-label").innerText(), "localhost");
  await pop.close();

  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: true, source: "test" }, rewritesEnabled: true }));
  pop = await open();
  await pop.getByRole("combobox", { name: "Style on localhost" }).click();
  await pop.getByRole("option", { name: "Casual" }).click();
  await wait(200);
  expect("Pro picks a Style", await stored("siteStyles"), { localhost: "casual" });
  await pop.getByRole("combobox", { name: "Style on localhost" }).click();
  await pop.getByRole("option", { name: "Same as elsewhere" }).click();
  await wait(200);
  expect("Same as elsewhere clears it", await stored("siteStyles"), {});
  await pop.close();
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: false } }));
}

if (want("tips")) {
  // The same text left in a field three times brings up the Snippet Tip, once
  // typing has stopped. Past the first day, with nothing shown before.
  const fresh = () =>
    sw.evaluate(() =>
      chrome.storage.local.set({
        tipsEnabled: true,
        snippets: [],
        license: { paid: false },
        tipLog: { shown: {}, declined: {}, counts: { _start: Date.now() - 2 * 86_400_000 } },
      }),
    );
  const tipOnPage = () =>
    page.evaluate(
      () =>
        document.querySelector("pebble-island")?.shadowRoot?.querySelector("[data-tip]")?.getAttribute("data-tip") ??
        null,
    );
  const leaveWith = async (text) => {
    await page.focus("#ta");
    await page.fill("#ta", text);
    await page.evaluate(() => document.activeElement?.blur());
    await page.focus("#ta");
    await page.fill("#ta", "");
    await page.evaluate(() => document.activeElement?.blur());
    await wait(150);
  };
  const expectTip = (label, got, want) => {
    log(`tips ${label}:`, JSON.stringify(got));
    if (JSON.stringify(got) !== JSON.stringify(want))
      throw new Error(`tips ${label}: expected ${JSON.stringify(want)}`);
  };
  const email = "reach.me@example.org";

  await fresh();
  await wait(200);
  await leaveWith(email);
  await leaveWith(email);
  await wait(2200);
  expectTip("twice is not enough", await tipOnPage(), null);
  await leaveWith(email);
  await wait(2200);
  expectTip("third time shows it", await tipOnPage(), "snippet");
  await shot("tips-snippet");
  const sr = page.locator("pebble-island").locator("[data-tip]");
  await sr.getByRole("button", { name: "Not now" }).first().click();
  // The card leaves with a short exit; under a full run that can take a beat longer.
  for (let i = 0; i < 20 && (await tipOnPage()); i++) await wait(100);
  expectTip("Not now hides it", await tipOnPage(), null);
  const after = await sw.evaluate(async () => (await chrome.storage.local.get("tipLog")).tipLog);
  expectTip("Not now is remembered", [!!after.shown.snippet, after.declined.snippet], [true, 1]);
  // Days apart: a fourth time doesn't bring it straight back.
  await leaveWith(email);
  await wait(2200);
  expectTip("cooldown holds it back", await tipOnPage(), null);

  // Taking it up opens Snippets with the text saved.
  await fresh();
  await wait(200);
  for (let i = 0; i < 3; i++) await leaveWith(email);
  await wait(2200);
  expectTip("shows again on a fresh log", await tipOnPage(), "snippet");
  const opened = ctx.waitForEvent("page");
  await sr.getByRole("button", { name: "Save as a Snippet" }).click();
  const opts = await opened;
  await opts.waitForLoadState();
  await wait(900);
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get("snippets")).snippets.map((s) => s.text));
  expectTip("Save as a Snippet saves it", saved, [email]);
  expectTip("and lands on Snippets", new URL(opts.url()).hash, "#/snippets");
  await opts.close();

  // At the free limit, the Tip's Pro action opens the upgrade sheet on the page
  // (no settings tab), and once Pro arrives it carries on to save the text.
  await fresh();
  await sw.evaluate(() =>
    chrome.storage.local.set({
      snippets: ["a", "b", "c"].map((t) => ({ id: t, trigger: `s${t}`, text: `saved ${t}` })),
    }),
  );
  await wait(200);
  for (let i = 0; i < 3; i++) await leaveWith(email);
  await wait(2200);
  expectTip("full: the Tip offers Pro", await tipOnPage(), "snippet");
  const pagesBefore = ctx.pages().length;
  await sr.getByRole("button", { name: "Unlock and save" }).click();
  await wait(500);
  const sheetOnPage = () =>
    page.evaluate(
      () =>
        document
          .querySelector("pebble-island")
          ?.shadowRoot?.querySelector("[data-upgrade]")
          ?.getAttribute("data-upgrade") ?? null,
    );
  expectTip("Unlock opens the sheet on the page", [await sheetOnPage(), ctx.pages().length], ["snippets", pagesBefore]);
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: true, source: "test" } }));
  await wait(300);
  const sheet = page.locator("pebble-island").locator("[data-upgrade]");
  const carried = ctx.waitForEvent("page");
  await sheet.getByRole("button", { name: "Save as a Snippet" }).click();
  const opts2 = await carried;
  await opts2.waitForLoadState();
  await wait(900);
  const saved2 = await sw.evaluate(async () =>
    (await chrome.storage.local.get("snippets")).snippets.map((s) => s.text),
  );
  expectTip("after Pro it saves the text", saved2.includes(email), true);
  // A tab in the background pauses animation; the sheet finishes leaving once it's back.
  await opts2.close();
  await page.bringToFront();
  for (let i = 0; i < 20 && (await sheetOnPage()); i++) await wait(100);
  expectTip("and the sheet is gone", await sheetOnPage(), null);
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: false } }));

  // Turned off: nothing, however often.
  await fresh();
  await sw.evaluate(() => chrome.storage.local.set({ tipsEnabled: false }));
  await wait(200);
  for (let i = 0; i < 3; i++) await leaveWith(email);
  await wait(2200);
  expectTip("off means off", await tipOnPage(), null);
  await sw.evaluate(() =>
    chrome.storage.local.set({ tipsEnabled: true, snippets: [], tipLog: { shown: {}, declined: {}, counts: {} } }),
  );
}
