import { sw, log, page, island, shot, wait, want } from "../harness.mjs";

// Steps: pagetheme, pickblue, snippets.

if (want("pagetheme")) {
  // "Match site": the Island follows the page's own look, not the OS.
  await sw.evaluate(() => chrome.storage.local.set({ theme: "page" }));
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("http://localhost:8765/");
  await page.addStyleTag({
    content:
      "html.night body{background:oklch(0.18 0.01 260);color:#eee} html.night textarea{background:transparent;color:#eee}",
  });
  const dark = () =>
    page.evaluate(() => {
      const sr = document.querySelector("pebble-island")?.shadowRoot;
      return sr?.querySelector(".island") ? !!sr.querySelector(".dark .island") : null;
    });
  const type = async (word) => {
    await page.click("#ta");
    await page.fill("#ta", "");
    await page.keyboard.type(word, { delay: 30 });
    await wait(500);
  };
  await type("we can meet tommorow");
  const light = await dark();
  await page.keyboard.press("Escape");
  // The site switches to dark with a class on <html> while the Field stays focused.
  await page.evaluate(() => document.documentElement.classList.add("night"));
  await wait(150);
  await type("see you tommorow");
  const night = await dark();
  await shot("50-page-dark");
  // OS dark, but the site itself stays light: the Island stays light.
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.documentElement.classList.remove("night"));
  await page.emulateMedia({ colorScheme: "dark" });
  await wait(150);
  await type("it is definately");
  const osDarkSiteLight = await dark();
  log(
    "page theme: light page →",
    light === false ? "light OK" : `WRONG (${light})`,
    "| html.night →",
    night === true ? "dark OK" : `WRONG (${night})`,
    "| OS dark, light site →",
    osDarkSiteLight === false ? "light OK" : `WRONG (${osDarkSiteLight})`,
  );
  await page.keyboard.press("Escape");
  await page.emulateMedia({ colorScheme: "light" });
  await sw.evaluate(() => chrome.storage.local.set({ theme: "system" }));
}

if (want("pickblue")) {
  // The blue pill and its white text are one clipped layer: catch it mid-glide.
  for (const scheme of ["light", "dark"]) {
    await sw.evaluate((t) => chrome.storage.local.set({ theme: t }), scheme);
    await page.goto("http://localhost:8765/");
    if (scheme === "dark")
      await page.addStyleTag({
        content: "body{background:#0f0f0f;color:#eee} textarea{background:#121212;color:#eee;border-color:#303030}",
      });
    await page.click("#ta");
    await page.keyboard.type("I relly want to go becuase", { delay: 25 });
    await wait(500);
    await shot(`51-${scheme}-typing`);
    await page.keyboard.press("Tab");
    await wait(400);
    await shot(`52-${scheme}-picked`);
    await page.keyboard.press("Tab");
    await wait(70);
    await shot(`53-${scheme}-mid-glide`);
    await wait(400);
    await shot(`54-${scheme}-landed`);
    await page.keyboard.press("Escape");
  }
  await sw.evaluate(() => chrome.storage.local.set({ theme: "system" }));
}

if (want("snippets")) {
  // ;name offers the Snippet as a Candidate; picking it replaces the mark and the name.
  await sw.evaluate(() =>
    chrome.storage.local.set({
      snippets: [
        { id: "a", trigger: "addr", text: "221B Baker Street, London" },
        { id: "b", trigger: "add", text: "Adding this now" },
        { id: "c", trigger: "mail2", text: "second@example.com" },
      ],
    }),
  );
  await wait(300);
  for (const sel of ["#ta", "#ce"]) {
    await page.click(sel);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("Ship to ;addr", { delay: 40 });
    // The Island may still be morphing out of the last step's Candidates: wait for it to settle.
    let shown = null;
    for (let t = 0; t < 20 && !shown?.text.includes("221B"); t++) {
      await wait(100);
      shown = await island();
    }
    log(`snippets ${sel}:`, shown?.text);
    if (!shown?.text.includes(";addr") || !shown.text.includes("221B"))
      throw new Error("snippets: ;addr should offer the address");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await wait(300);
    const text = await page.evaluate((s) => {
      const el = document.querySelector(s);
      return "value" in el ? el.value : el.innerText;
    }, sel);
    log(`snippets ${sel} after:`, JSON.stringify(text));
    if (text.trim() !== "Ship to 221B Baker Street, London")
      throw new Error(`snippets ${sel}: the mark and name should be replaced`);
    // Inside a word, the mark is just punctuation.
    await page.keyboard.type(" a;add", { delay: 40 });
    await wait(400);
    if ((await island())?.text.includes("Adding")) throw new Error("snippets: a;add should not offer a Snippet");
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    // Names take digits.
    await page.keyboard.type("to ;mail2", { delay: 40 });
    let digits = null;
    for (let t = 0; t < 20 && !digits?.text.includes("second@"); t++) {
      await wait(100);
      digits = await island();
    }
    if (!digits?.text.includes("second@")) throw new Error(`snippets ${sel}: ;mail2 should offer its text`);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await wait(200);
  }
  // A page script writing ;addr and firing input itself never sees the Snippets.
  await page.click("#ta");
  await page.evaluate(() => {
    const ta = document.querySelector("#ta");
    ta.value = "Ship to ;addr";
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.dispatchEvent(new InputEvent("input", { bubbles: true, data: "r", inputType: "insertText" }));
  });
  await wait(900);
  if ((await island())?.text.includes("221B")) throw new Error("snippets: untrusted input should not list Snippets");
  await page.fill("#ta", "");
  await sw.evaluate(() => chrome.storage.local.set({ snippets: [] }));
}
