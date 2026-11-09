import { island, log, page, shot, wait, want } from "../harness.mjs";
import { CSS_FIXTURE, FIXTURES, baseUiBundle } from "../modal-fixtures.mjs";

// Steps: modal.

// Fields inside dialogs that keep focus and presses to themselves, one per
// common way of building them (see modal-fixtures.mjs). In each: a Candidate
// can be clicked without the dialog closing, Alt opens the Composer and it
// keeps focus, Esc gives the Field back, and once the Island has gone Pebble's
// host is back at the page's root. Then rules that count children from the end
// are the same before and after.
if (want("modal")) {
  const sr = `document.querySelector("pebble-island").shadowRoot`;
  const where = () =>
    page.evaluate(() => {
      const p = document.querySelector("pebble-island")?.parentElement;
      return !p ? "(gone)" : p === document.documentElement ? "(root)" : p.id || p.className || p.tagName;
    });
  const composerFocused = () => page.evaluate(`${sr}.activeElement?.getAttribute("aria-label") === "Instruction"`);
  const fieldText = (id) =>
    page.evaluate((id) => {
      const el = document.getElementById(id);
      return el ? ("value" in el ? el.value : el.textContent) : null;
    }, id);
  const dialogOpen = (id) =>
    page.evaluate((id) => {
      const el = document.getElementById(id);
      return !!el?.isConnected && (!(el instanceof HTMLDialogElement) || el.open);
    }, id);
  const until = async (fn, ms = 6000) => {
    for (let t = 0; t < ms; t += 100) {
      if (await fn()) return true;
      await wait(100);
    }
    return false;
  };

  const run = async ({ name, field, dialog, script, bundle }) => {
    if (bundle) await page.addScriptTag({ path: baseUiBundle() });
    await page.evaluate(script);
    await page.waitForSelector(`#${field}`);
    await page.click(`#${field}`);
    const height = () => page.evaluate((id) => document.getElementById(id).offsetHeight, dialog);
    const h0 = await height();

    // A Candidate, clicked: the word is fixed and the dialog stays.
    await page.keyboard.type("We recieve", { delay: 20 });
    const pill = await until(async () => ((await island())?.text ?? "").includes("receive"));
    const beside = await where();
    const h1 = await height();
    if (!pill) throw new Error(`${name}: expected Candidates for "recieve"`);
    await page.locator("pebble-island >> [role=option]").first().click();
    await wait(400);
    const fixed = await fieldText(field);
    log(`${name}: pill with host in ${beside}, dialog height ${h0} → ${h1}; clicked → "${String(fixed)}"`);
    if (!(await dialogOpen(dialog))) throw new Error(`${name}: clicking a Candidate closed the page's dialog`);
    if (!fixed?.includes("We receive")) throw new Error(`${name}: clicking a Candidate should fix the word`);
    if (h1 !== h0) throw new Error(`${name}: the host should take no space in the dialog`);

    // Alt: the Composer opens and keeps focus; Esc gives the Field back.
    await page.keyboard.press("End");
    await page.keyboard.type(" the letter.", { delay: 15 });
    await wait(300);
    await page.keyboard.down("Alt");
    await wait(60);
    await page.keyboard.up("Alt");
    await wait(700);
    const focused = await composerFocused();
    const shown = (await island())?.text ?? "(hidden)";
    log(`${name}: Alt →`, focused ? "Composer focused" : `not focused (${shown})`);
    await shot(`modal-${name}`);
    if (!focused) throw new Error(`${name}: Alt should open the Composer and keep focus there`);
    await page.keyboard.type("kinder", { delay: 25 });
    const typed = await page.evaluate(`${sr}.querySelector("textarea")?.value ?? null`);
    if (typed !== "kinder") throw new Error(`${name}: typing should land in the Composer, got ${typed}`);
    await page.keyboard.press("Escape");
    await wait(500);
    const back = await page.evaluate(() => document.activeElement?.id);
    if ((await island()) !== null || back !== field)
      throw new Error(`${name}: Esc should close the Composer and give focus back to #${field}`);
    if (!(await dialogOpen(dialog))) throw new Error(`${name}: Esc in the Composer closed the page's dialog`);

    // The Island gone: the host goes back to the root.
    const home = (await until(async () => (await where()) === "(root)", 2000)) ? "(root)" : await where();
    log(`${name}: after Esc, focus on #${back}, host in ${home}`);
    if (home !== "(root)") throw new Error(`${name}: the host should go back to the page's root`);
    await page.evaluate(() => window.__unmount?.());
    await wait(200);
  };

  // MODAL_ONLY=<name> runs one dialog (and skips the CSS check).
  const only = process.env.MODAL_ONLY;
  for (const f of FIXTURES) if (!only || f.name === only) await run(f);
  if (!only) {
    // Rules counting from the end see the host only while the Island shows.
    await page.evaluate(CSS_FIXTURE);
    const look = () =>
      page.evaluate(() => ({
        lastBorder: getComputedStyle(document.getElementById("css-last")).borderBottomWidth,
        onlyOutline: getComputedStyle(document.getElementById("css-only")).outlineWidth,
      }));
    const before = await look();
    for (const id of ["css-ta", "css-only"]) {
      await page.click(`#${id}`);
      await page.keyboard.type("We recieve", { delay: 20 });
      await until(async () => ((await island())?.text ?? "").includes("receive"));
      const during = await look();
      log(`css: with the pill in #${id}, host in ${await where()}:`, JSON.stringify(during));
      await page.keyboard.press("Escape");
      await page.click("#ta");
      await until(async () => (await where()) === "(root)", 2000);
    }
    const after = await look();
    log("css: before", JSON.stringify(before), "after", JSON.stringify(after));
    if (JSON.stringify(after) !== JSON.stringify(before))
      throw new Error("css: the page's own rules should look the same once the Island has gone");
    await page.evaluate(() => document.getElementById("css-fixture").remove());
    await page.fill("#ta", "");
  }
}
