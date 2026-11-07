import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Renders logo.svg to the extension's icon sizes and a light/dark preview sheet.
//   node design/logo/render.mjs design/logo/<folder>   (reads <folder>/logo.svg, and small.svg for 16/32 if present)
import { chromium } from "playwright-core";

const dir = process.argv[2] ? path.resolve(process.argv[2]) : import.meta.dirname;
const svg = fs.readFileSync(path.join(dir, "logo.svg"), "utf8");
const exe = fs
  .readdirSync(path.join(os.homedir(), ".cache/ms-playwright"))
  .filter((d) => d.startsWith("chromium-"))
  .map((d) => path.join(os.homedir(), ".cache/ms-playwright", d, "chrome-linux64/chrome"))
  .find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage();
const url = `data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}`;
const smallFile = path.join(dir, "small.svg");
const smallUrl = fs.existsSync(smallFile)
  ? `data:image/svg+xml;base64,${fs.readFileSync(smallFile).toString("base64")}`
  : url;
// Toolbar sizes fill their square; 48 and up keep the Store's 16px padding.
const src = (size) => (size <= 32 ? smallUrl : url);
for (const size of [16, 32, 48, 96, 128, 1024]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(
    `<html><body style="margin:0;background:transparent"><img src="${src(size)}" width="${size}" height="${size}" style="display:block"></body></html>`,
  );
  await page.screenshot({ path: path.join(dir, `icon-${size}.png`), omitBackground: true });
}
const sizes = [16, 32, 48, 128];
const row = (bg) =>
  `<div style="display:flex;gap:28px;align-items:flex-end;padding:28px;background:${bg}">${sizes
    .map((s) => `<img src="${src(s)}" width="${s}" height="${s}">`)
    .join("")}</div>`;
await page.setViewportSize({ width: 400, height: 380 });
await page.setContent(`<html><body style="margin:0">${row("#f3f3f1")}${row("#202124")}</body></html>`);
await page.screenshot({ path: path.join(dir, "preview-sizes.png") });
await browser.close();
