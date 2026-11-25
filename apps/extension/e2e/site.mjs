import path from "node:path";
import { ctx, log, SHOTS, wait } from "./harness.mjs";

// A page served at a real site's address, for the steps that check a site
// rule or a site's quirk without anyone's login (see the to-dos in
// docs/grammarly-site-quirks.md). Each is a new tab; `close()` drops it and its route.

const STYLE = `<style>
  body { font: 16px/1.5 system-ui; margin: 24px; }
  textarea, input, [contenteditable] { display: block; width: 520px; margin: 0 0 16px; font: inherit; padding: 8px; border: 1px solid #ccc; }
  textarea, [contenteditable] { min-height: 80px; }
</style>`;

/** Open `html` (a body) at `url`, with the extension running in it. */
export async function sitePage(url, html, label = new URL(url).host) {
  const pattern = `${new URL(url).origin}/**`;
  const handler = (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head><meta charset="utf-8">${STYLE}</head><body>${html}</body></html>`,
    });
  await ctx.route(pattern, handler);
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && log(`  [${label} page error]`, m.text()));
  page.on("pageerror", (e) => log(`  [${label} pageerror]`, e.message));
  await page.goto(url);

  /** The Marks drawn now: each one's kind and box. */
  const marks = () =>
    page.evaluate(() => {
      const sr = document.querySelector("pebble-island")?.shadowRoot;
      return [...(sr?.querySelectorAll(".pebble-marks .content > div") ?? [])].map((el) => {
        const b = el.firstElementChild?.getBoundingClientRect();
        return { kind: el.className.split(" ")[0], x: b?.x ?? 0, y: b?.y ?? 0, w: b?.width ?? 0 };
      });
    });
  /** The Island's text while it shows (seen: opacity above 0), else null. */
  const island = () =>
    page.evaluate(() => {
      const shown = [...(document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".island") ?? [])].find(
        (el) => Number(getComputedStyle(el).opacity) > 0,
      );
      return shown ? shown.innerText.replace(/\s+/g, " ").trim() : null;
    });
  /** Wait for `ok()` to hold, up to `ms`; its last answer either way. */
  const until = async (ok, ms = 5000) => {
    let last;
    for (let t = 0; t < ms; t += 100) {
      last = await ok();
      if (last) return last;
      await wait(100);
    }
    return last;
  };
  /** Marks once they stop changing (the layer agrees twice running), or after `ms`. */
  const settledMarks = async (ms = 4000) => {
    let last = "";
    let m = [];
    for (let t = 0; t < ms; t += 150) {
      m = await marks();
      const key = JSON.stringify(m);
      if (m.length && key === last) break;
      last = key;
      await wait(150);
    }
    return m;
  };
  const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
  const close = async () => {
    await page.close();
    await ctx.unroute(pattern, handler);
  };
  return { page, marks, settledMarks, island, until, shot, close };
}

/** Fail the step `label` unless `ok`. */
export function expect(ok, label, what) {
  if (!ok) throw new Error(`${label}: ${what}`);
}
