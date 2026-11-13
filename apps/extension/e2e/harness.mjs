import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

// The e2e's shared setup: the browser with the built extension, the bench page, and helpers.

export const ROOT = path.resolve(import.meta.dirname, "..");
export const EXT = path.join(ROOT, ".output/chrome-mv3");
export const SHOTS = path.join(ROOT, ".output/e2e");
fs.mkdirSync(SHOTS, { recursive: true });
export const profile = fs.mkdtempSync(path.join(os.tmpdir(), "pebble-e2e-"));
export const bench = fs.readFileSync(path.join(import.meta.dirname, "bench.html"));
// E2E_PORT moves the bench page when 8765 is taken (another run, another worktree).
export const BENCH = `http://localhost:${process.env.E2E_PORT ?? 8765}/`;
export const server = http.createServer((_, res) => res.end(bench)).listen(new URL(BENCH).port);
export const CHROMIUM =
  process.env.CHROMIUM ??
  fs
    .readdirSync(path.join(os.homedir(), ".cache/ms-playwright"))
    .filter((d) => d.startsWith("chromium-"))
    .map((d) => path.join(os.homedir(), ".cache/ms-playwright", d, "chrome-linux64/chrome"))
    .find((p) => fs.existsSync(p));
export const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: CHROMIUM,
  headless: !process.env.HEADED,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  viewport: { width: 900, height: 760 },
  deviceScaleFactor: 2,
});
export const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
export const extId = new URL(sw.url()).host;
export const log = (...a) => console.log(...a);
export const page = await ctx.newPage();
page.on("console", (m) => m.type() === "error" && log("  [page error]", m.text()));
page.on("pageerror", (e) => log("  [pageerror]", e.message));
await page.goto(BENCH);

// A view that has faded out can stay in the DOM a while (see Slot's
// data-leaving), so the text is read from the live view only.
export const island = (on = page) =>
  on.evaluate(() => {
    const sr = document.querySelector("pebble-island")?.shadowRoot;
    const el = sr?.querySelector(".island");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const live = [...(el.firstElementChild?.children ?? [])].filter((slot) => !slot.hasAttribute("data-leaving"));
    return {
      text: live
        .map((slot) => slot.innerText)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
      x: Math.round(r.x),
      y: Math.round(r.y),
      w: Math.round(r.width),
      h: Math.round(r.height),
    };
  });
// Wait until the newest shell shows just the Rewrites (no Composer still fading out).
export const rewritesSettled = async (ms = 20000) => {
  const probe = `(() => { const all = document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".island") ?? []; const el = all[all.length - 1]; return !!el && !!el.querySelector("[data-rewrite]") && !el.querySelector("textarea"); })()`;
  for (let t = 0; t < ms && !(await page.evaluate(probe)); t += 100) await wait(100);
};
// Tab cycles through the Rewrites showing and wraps; Shift+Tab goes back. Focus stays in the field.
export const tabCycle = async (label, fieldId) => {
  const last = () =>
    `(() => { const all = document.querySelector("pebble-island").shadowRoot.querySelectorAll(".island"); return all[all.length - 1]; })()`;
  const highlighted = () =>
    page.evaluate(
      `${last()}?.querySelector("[data-rewrite]:has([aria-selected=true])")?.getAttribute("data-rewrite") ?? null`,
    );
  // Headless can take a moment to mark the first one after the list lands.
  for (let t = 0; t < 3000 && (await highlighted()) === null; t += 100) await wait(100);
  const count = await page.evaluate(`${last()}?.querySelectorAll("[data-rewrite]").length ?? 0`);
  const seen = [await highlighted()];
  for (let i = 0; i < count; i++) {
    await page.keyboard.press("Tab");
    await wait(80);
    seen.push(await highlighted());
  }
  await page.keyboard.press("Shift+Tab");
  await wait(80);
  seen.push(await highlighted());
  const start = Number(seen[0]);
  const expected = [...Array(count + 1)]
    .map((_, i) => String((start + i) % count))
    .concat(String((start + count - 1) % count));
  log(`${label}: Tab over ${count} Rewrites:`, seen.join(" → "));
  if (seen.join() !== expected.join())
    throw new Error(`${label}: Tab should cycle the Rewrites (${expected.join(" → ")})`);
  if ((await page.evaluate(() => document.activeElement?.id)) !== fieldId)
    throw new Error(`${label}: Tab must not move focus out of the field`);
  // Back where it started.
  await page.keyboard.press("Tab");
  await wait(80);
};
/**
 * A fixture page script in e2e/fixtures/<name>.jsx, bundled with the real
 * libraries it imports (Vite comes with WXT, so its CLI rather than an import).
 */
export function bundleFixture(name) {
  execFileSync(path.join(ROOT, "node_modules/.bin/vite"), ["build", "--config", "e2e/fixtures/vite.config.mjs"], {
    cwd: ROOT,
    env: { ...process.env, FIXTURE: name },
    stdio: ["ignore", "ignore", "inherit"],
  });
  return path.join(SHOTS, `fixtures/${name}.js`);
}
export const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export const steps = process.argv.slice(2);
export const want = (s) => !steps.length || steps.includes(s);
