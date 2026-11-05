// Renders logo.svg to the extension's icon sizes and a light/dark preview sheet.
//   node design/logo/render.mjs design/logo/<folder>   (reads <folder>/logo.svg)
import { chromium } from "playwright-core";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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
for (const size of [16, 32, 48, 96, 128, 1024]) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<html><body style="margin:0;background:transparent"><img src="${url}" width="${size}" height="${size}" style="display:block"></body></html>`);
  await page.screenshot({ path: path.join(dir, `icon-${size}.png`), omitBackground: true });
}
const sizes = [16, 32, 48, 128];
const row = (bg) =>
  `<div style="display:flex;gap:28px;align-items:flex-end;padding:28px;background:${bg}">${sizes
    .map((s) => `<img src="${url}" width="${s}" height="${s}">`)
    .join("")}</div>`;
await page.setViewportSize({ width: 400, height: 380 });
await page.setContent(`<html><body style="margin:0">${row("#f3f3f1")}${row("#202124")}</body></html>`);
await page.screenshot({ path: path.join(dir, "preview-sizes.png") });
await browser.close();
