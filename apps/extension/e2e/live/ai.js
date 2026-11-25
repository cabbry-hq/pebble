const clickText = (re) => async (page) => {
  await page
    .locator("button, [role=button]")
    .filter({ hasText: re })
    .first()
    .click({ timeout: 8000 })
    .catch(async () => {
      await page
        .getByText(re)
        .first()
        .click({ timeout: 5000 })
        .catch(() => {});
    });
  await h.wait(3000);
};
const SITES = [
  { name: "X (Draft.js)", url: "https://x.com/compose/post", sel: "div[data-testid='tweetTextarea_0']", settle: 6000 },
  {
    name: "Facebook (Lexical)",
    url: "https://www.facebook.com/",
    sel: "div[role=dialog] div[contenteditable=true][role=textbox]",
    settle: 6000,
    before: clickText(/on your mind/i),
  },
  {
    name: "LinkedIn (Quill)",
    url: "https://www.linkedin.com/feed/",
    sel: "div[role=dialog] [contenteditable=true], .ql-editor",
    settle: 7000,
    before: async (page) => {
      const b = page
        .locator("button, [role=button]")
        .filter({ hasText: /^\s*Start a post\s*$/ })
        .first();
      await b.click({ timeout: 8000 }).catch(async () => {
        await page
          .getByText("Start a post", { exact: true })
          .first()
          .click({ timeout: 5000 })
          .catch(() => {});
      });
      await h.wait(3500);
    },
  },
  {
    name: "Gmail",
    url: "https://mail.google.com/mail/u/0/#inbox",
    sel: "div[g_editable=true][contenteditable=true]",
    settle: 8000,
    before: clickText(/^Compose$/),
    after: async (page) => {
      await page
        .locator("[aria-label^='Discard draft']")
        .first()
        .click({ timeout: 5000 })
        .catch(() => {});
    },
  },
  {
    name: "Outlook (Roosterjs)",
    url: "https://outlook.live.com/mail/0/deeplink/compose",
    sel: "div[aria-label='Message body'][contenteditable=true]",
    settle: 12000,
    after: async (page) => {
      await page
        .getByRole("button", { name: /^Discard$/i })
        .first()
        .click({ timeout: 5000 })
        .catch(() => {});
      await h.wait(800);
      await page
        .getByRole("button", { name: /^(OK|Discard)$/i })
        .first()
        .click({ timeout: 3000 })
        .catch(() => {});
    },
  },
];
const ORIGINAL = "i relly want to go their tommorow";
const results = [];
for (const site of SITES) {
  const r = { site: site.name };
  let page;
  try {
    page = await h.open(context, site.url, site.settle ?? 4500);
    if (site.before) await site.before(page);
    let el = null;
    for (let i = 0; i < 8 && !el; i++) {
      for (const f of page.frames()) {
        const x = await f.$(site.sel).catch(() => null);
        if (x && (await x.isVisible().catch(() => false))) {
          el = x;
          break;
        }
      }
      if (!el) await h.wait(1000);
    }
    if (!el) {
      r.error = "field not found";
      results.push(r);
      await page.close();
      continue;
    }
    await el.click({ force: true });
    await h.wait(1200);
    await page.keyboard.type(ORIGINAL, { delay: 15 });
    await h.wait(800);
    // Close Candidates only if they're up: a stray Esc would close the site's composer.
    if (await h.island(page)) {
      await page.keyboard.press("Escape");
      await h.wait(300);
    }
    await page.keyboard.down("Alt");
    await h.wait(1300);
    await page.keyboard.up("Alt");
    let shown = null;
    for (let i = 0; i < 60; i++) {
      await h.wait(300);
      shown = await h.island(page);
      if (shown?.text?.includes("to refine")) break;
    }
    r.rewrite = shown?.text?.replace(/^1 /, "").split(" 2 ")[0].split(" 1 apply")[0].slice(0, 70);
    await page.keyboard.press("1");
    await h.wait(900);
    const after = ((await h.fieldText(page)) ?? "").trim();
    r.after = after.slice(0, 80);
    r.replaced = !/relly|tommorow/.test(after) && after.length > 0 && after.length < ORIGINAL.length * 2.2;
    await page.keyboard.press("Control+Z");
    await h.wait(700);
    const undone = ((await h.fieldText(page)) ?? "").trim();
    r.undo = /relly/.test(undone) ? "restores original" : `→ ${undone.slice(0, 40)}`;
    await h.clear(page);
    if (site.after) await site.after(page);
  } catch (e) {
    r.error = String(e.message).split("\n")[0].slice(0, 140);
  }
  results.push(r);
  if (page) await page.close().catch(() => {});
}
return results;
