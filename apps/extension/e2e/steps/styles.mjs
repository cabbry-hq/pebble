import { ctx, sw, extId, log, page, shot, wait, want } from "../harness.mjs";

// Steps: style, stylemenu.

if (want("style")) {
  // The Composer shows the Style it'll use; Tab moves to the next one.
  await sw.evaluate(() =>
    chrome.storage.local.set({
      styles: [
        { id: "default", name: "Default", prompt: "Fix grammar" },
        { id: "casual", name: "Casual", prompt: "Keep it casual" },
        { id: "formal", name: "Formal", prompt: "Make it formal" },
      ],
      defaultStyleId: "default",
      license: { paid: false },
    }),
  );
  await wait(300);
  const chip = () =>
    page.evaluate(() =>
      document
        .querySelector("pebble-island")
        ?.shadowRoot?.querySelector(".island [data-style]")
        ?.getAttribute("data-style"),
    );
  const expectStyle = async (label, name) => {
    await wait(300);
    const now = await chip();
    log(`style ${label}:`, now);
    if (now !== name) throw new Error(`style ${label}: expected ${name}, got ${now}`);
  };
  await page.click("#ta");
  await page.fill("#ta", "hello there");
  await page.keyboard.down("Alt");
  await wait(40);
  await page.keyboard.up("Alt");
  await wait(300);
  await expectStyle("open", "Default");
  await page.keyboard.press("Tab");
  await expectStyle("Tab", "Casual");
  // Free: two Styles, so Tab comes back round to the first.
  await page.keyboard.press("Tab");
  await expectStyle("Tab again (free)", "Default");
  await page.keyboard.press("Shift+Tab");
  await expectStyle("Shift+Tab", "Casual");
  await page.keyboard.press("Escape");
  // Pro: all three, and the site's own Style first.
  await sw.evaluate(() =>
    chrome.storage.local.set({ license: { paid: true, source: "test" }, siteStyles: { localhost: "formal" } }),
  );
  await wait(300);
  await page.click("#ta");
  await page.keyboard.down("Alt");
  await wait(40);
  await page.keyboard.up("Alt");
  await wait(300);
  await expectStyle("Pro, site Style", "Formal");
  await page.keyboard.press("Tab");
  await expectStyle("Pro, Tab wraps", "Default");
  await page.keyboard.press("Escape");
  // From a Tip on Slack: Styles gives the site the Style a chat suits, adding
  // Casual from the starters when it isn't there; one already there is reused.
  const siteTip = async (site, kind) => {
    const opts = await ctx.newPage();
    await opts.goto(`chrome-extension://${extId}/options.html#/styles?site=${site}&kind=${kind}`);
    await wait(900);
    const got = await sw.evaluate(async () => chrome.storage.local.get(["styles", "siteStyles"]));
    await opts.close();
    return got;
  };
  await sw.evaluate(() => chrome.storage.local.set({ siteStyles: {} }));
  let got = await siteTip("app.slack.com", "chat");
  const casualId = got.siteStyles["app.slack.com"];
  log("style tip on Slack:", JSON.stringify(got.siteStyles), got.styles.map((s) => s.name).join(","));
  if (got.styles.find((s) => s.id === casualId)?.name !== "Casual")
    throw new Error("style tip: Slack should get Casual");
  await sw.evaluate(() =>
    chrome.storage.local.set({ styles: [{ id: "default", name: "Default", prompt: "Fix grammar" }] }),
  );
  got = await siteTip("mail.google.com", "email");
  const pro = got.styles.filter((s) => s.name === "Professional");
  log("style tip on Gmail:", JSON.stringify(got.siteStyles), got.styles.map((s) => s.name).join(","));
  if (pro.length !== 1 || got.siteStyles["mail.google.com"] !== pro[0].id)
    throw new Error("style tip: Gmail should get one Professional");
  got = await siteTip("mail.google.com", "email");
  if (got.styles.filter((s) => s.name === "Professional").length !== 1)
    throw new Error("style tip: a second visit adds nothing");
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: false }, siteStyles: {} }));
  await page.fill("#ta", "");
}

if (want("stylemenu")) {
  // The Style chip: switching names keeps the chip one line tall, a click opens
  // the list above the Island, a pick sets it and hands focus back to the
  // Composer, and Tab still moves on without the menu.
  await sw.evaluate(() =>
    chrome.storage.local.set({
      styles: [
        { id: "default", name: "Default", prompt: "Fix grammar" },
        { id: "pro", name: "Professional", prompt: "Make it professional" },
        { id: "formal", name: "Formal", prompt: "Make it formal" },
      ],
      defaultStyleId: "default",
      license: { paid: true, source: "test" },
      siteStyles: {},
    }),
  );
  await wait(300);
  const sr = "document.querySelector('pebble-island').shadowRoot";
  const chipBox = () =>
    page.evaluate(
      `(() => { const r = ${sr}.querySelector('.island [data-style]').getBoundingClientRect(); return { h: Math.round(r.height), name: ${sr}.querySelector('.island [data-style]').dataset.style }; })()`,
    );
  await page.click("#ta");
  await page.fill("#ta", "hello there");
  await page.keyboard.down("Alt");
  await wait(40);
  await page.keyboard.up("Alt");
  await wait(500);
  const before = await chipBox();
  await page.keyboard.press("Tab");
  const heights = [];
  for (let i = 0; i < 8; i++) {
    heights.push((await chipBox()).h);
    await wait(25);
  }
  const after = await chipBox();
  log("chip while switching:", before.name, "→", after.name, "heights", heights.join(","));
  if (after.name !== "Professional") throw new Error("stylemenu: Tab should move to Professional");
  if (heights.some((h) => h !== before.h))
    throw new Error(`stylemenu: the chip changed height while switching (${before.h} → ${heights.join(",")})`);
  await page.click("pebble-island >> .island [data-style]");
  for (
    let t = 0;
    t < 2000 && (await page.evaluate(`${sr}.querySelectorAll('[role=menuitemradio]').length`)) !== 3;
    t += 50
  )
    await wait(50);
  await wait(250); // the open animation
  const menu = await page.evaluate(`(() => {
    const root = ${sr};
    const items = [...root.querySelectorAll('[role=menuitemradio]')];
    if (items.length !== 3) return { items: items.map((i) => i.outerHTML.slice(0, 120)), onTop: false };
    const r = items[2].getBoundingClientRect();
    const hit = root.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { items: items.map((i) => i.textContent + (i.getAttribute('aria-checked') === 'true' ? '*' : '')), onTop: !!hit && items[2].contains(hit) };
  })()`);
  log("menu:", JSON.stringify(menu));
  await shot("61-style-menu");
  if (!menu || menu.items.length !== 3 || !menu.items[1].endsWith("*"))
    throw new Error("stylemenu: the menu should list three Styles with Professional checked");
  if (!menu.onTop) throw new Error("stylemenu: the menu is under the Island or the page");
  await page.click("pebble-island >> [role=menuitemradio] >> text=Formal");
  // Headless draws the blur in software, so the menu's fade can run long.
  const menuGone = async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 2000 && (await page.evaluate(`!!${sr}.querySelector('[role=menu]')`))) await wait(50);
    return Date.now() - t0;
  };
  log("menu closed after", await menuGone(), "ms");
  const picked = await chipBox();
  const state = await page.evaluate(
    `(() => ({ menu: !!${sr}.querySelector('[role=menu]'), focus: ${sr}.activeElement?.getAttribute('aria-label'), composer: !!${sr}.querySelector('[aria-label=Instruction]') }))()`,
  );
  log("picked:", picked.name, JSON.stringify(state));
  if (picked.name !== "Formal") throw new Error("stylemenu: picking Formal should set it");
  if (state.menu || !state.composer || state.focus !== "Instruction")
    throw new Error("stylemenu: the menu should close, leaving the Composer open and focused");
  await page.keyboard.press("Tab");
  await wait(300);
  log("Tab after the menu:", (await chipBox()).name);
  if ((await chipBox()).name !== "Default") throw new Error("stylemenu: Tab should wrap to Default");
  // Esc in the menu closes only the menu.
  await page.click("pebble-island >> .island [data-style]");
  for (
    let t = 0;
    t < 2000 && (await page.evaluate(`${sr}.querySelectorAll('[role=menuitemradio]').length`)) !== 3;
    t += 50
  )
    await wait(50);
  await wait(250);
  await page.keyboard.press("Escape");
  await menuGone();
  await wait(100);
  const esc = await page.evaluate(
    `(() => ({ menu: !!${sr}.querySelector('[role=menu]'), composer: !!${sr}.querySelector('[aria-label=Instruction]'), focus: ${sr}.activeElement?.getAttribute('aria-label'), layer: ${sr}.querySelector('.pebble-layer[data-layer=style-menu]')?.matches(':popover-open') }))()`,
  );
  log("Esc in the menu:", JSON.stringify(esc));
  if (esc.menu || !esc.composer || esc.focus !== "Instruction" || esc.layer)
    throw new Error("stylemenu: Esc in the menu should close just the menu, back to the Composer");
  // Dark, for a look.
  await sw.evaluate(() => chrome.storage.local.set({ theme: "dark" }));
  await wait(300);
  await page.click("pebble-island >> .island [data-style]");
  for (
    let t = 0;
    t < 2000 && (await page.evaluate(`${sr}.querySelectorAll('[role=menuitemradio]').length`)) !== 3;
    t += 50
  )
    await wait(50);
  await wait(400);
  await shot("62-style-menu-dark");
  await page.keyboard.press("Escape");
  await menuGone();
  await sw.evaluate(() => chrome.storage.local.set({ theme: "light" }));
  await wait(300);
  // The close hint is a button.
  await page.click("pebble-island >> button:has-text('close')");
  let closed = false;
  for (let t = 0; t < 2000 && !closed; t += 100) {
    await wait(100);
    closed = await page.evaluate(`!${sr}.querySelector('[aria-label=Instruction]')`);
  }
  log("close clicked:", closed ? "Composer closed" : "still open");
  if (!closed) throw new Error("stylemenu: clicking close should close the Composer");
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: false }, siteStyles: {} }));
  await page.fill("#ta", "");
}
