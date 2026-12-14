import { ctx, log, sw, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";

// Steps: cross-frames.
//
// A box in a frame from another site (an embedded comment form, a support
// widget) is part of the tab's site, as the popup shows it: "Off on this site"
// and the site's Style are the tab's, not the frame's own address.

if (want("cross-frames")) {
  const FRAME = "https://widget.pebble.test/";
  const frameRoute = (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><body style="margin:8px"><textarea id="box" style="width:480px;height:90px;font:16px system-ui"></textarea></body></html>`,
    });
  await ctx.route(`${new URL(FRAME).origin}/**`, frameRoute);
  const set = (items) => sw.evaluate((items) => chrome.storage.local.set(items), items);
  await set({ disabledSites: ["top.pebble.test"] });
  const site = await sitePage(
    "https://top.pebble.test/",
    `<p>A widget from another site below.</p><iframe id="w" src="${FRAME}" style="width:520px;height:160px;border:1px solid #ccc"></iframe>`,
    "cross-frames",
  );
  const frame = () => site.page.frame({ url: FRAME });
  await site.until(async () => !!frame(), 3000);
  /** What Pebble shows in the frame: its Marks, and the Island's text. */
  const inFrame = () =>
    frame().evaluate(() => {
      const sr = document.querySelector("pebble-island")?.shadowRoot;
      const shown = [...(sr?.querySelectorAll(".island") ?? [])].find((el) => Number(getComputedStyle(el).opacity) > 0);
      return {
        marks: sr?.querySelectorAll(".pebble-marks .content > div").length ?? 0,
        island: shown ? shown.innerText.replace(/\s+/g, " ").trim() : null,
      };
    });

  // Off on the tab's site: nothing in the frame either.
  await site.page.frameLocator("#w").locator("#box").click();
  await site.page.keyboard.type("We recieve teh letter.", { delay: 20 });
  await wait(2500);
  const off = await inFrame();
  log("cross-frames: off on top.pebble.test:", JSON.stringify(off));
  expect(!off.marks && !off.island, "cross-frames", "a site turned off should be off in its frames too");

  // On again: the frame gets Marks (it works at all).
  await set({ disabledSites: [] });
  const on = await site.until(async () => {
    const now = await inFrame();
    return now.marks > 0 && now;
  }, 5000);
  log("cross-frames: on:", JSON.stringify(on));
  expect(!!on, "cross-frames", "with the site on, the frame should get Marks");

  // The tab's site has its own Style (Pro): the frame's Composer starts on it.
  const kept = await sw.evaluate(() => chrome.storage.local.get(["styles", "defaultStyleId"]));
  const style = (id, name) => ({ id, name, prompt: "Rewrite it" });
  await set({
    license: { paid: true, source: "test" },
    styles: [style("default", "Default"), style("casual", "Casual")],
    defaultStyleId: "default",
    siteStyles: { "top.pebble.test": "casual" },
  });
  await wait(300);
  await site.page.keyboard.press("End");
  await site.page.keyboard.down("Alt");
  await wait(60);
  await site.page.keyboard.up("Alt");
  const composer = await site.until(async () => (await inFrame()).island, 2000);
  log("cross-frames: Composer:", JSON.stringify(composer));
  expect(/casual/i.test(composer ?? ""), "cross-frames", "the frame's Composer should start on the tab's site Style");
  await site.page.keyboard.press("Escape");

  await set({ license: { paid: false }, siteStyles: {} });
  await sw.evaluate(async (kept) => {
    await chrome.storage.local.remove(["styles", "defaultStyleId"]);
    await chrome.storage.local.set(kept);
  }, kept);
  await site.close();
  await ctx.unroute(`${new URL(FRAME).origin}/**`, frameRoute);
}
