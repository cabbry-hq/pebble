import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Renders all four Island-style drafts side by side: big, in a Store listing (light/dark),
// and at toolbar size.   node design/logo/islands/sheet.mjs   (from the repo root)
import { chromium } from "playwright-core";
const dir = import.meta.dirname;
const opts = [
  ["float", "A"],
  ["glass", "B"],
  ["morph", "C"],
  ["pebble", "D"],
];
const uri = (f) => `data:image/svg+xml;base64,${fs.readFileSync(path.join(dir, f)).toString("base64")}`;
const card = ([id, letter]) => {
  const big = uri(`${id}/logo.svg`),
    small = uri(`${id}/small.svg`);
  const strip = (bg, fg) => `<div class="strip" style="background:${bg};color:${fg}">
    <img src="${big}" width="128" height="128" style="margin:-16px">
    <img src="${big}" width="48" height="48"><img src="${small}" width="32" height="32"><img src="${small}" width="16" height="16"></div>`;
  return `<section><h2>${letter}</h2><div class="hero"><img src="${big}" width="256" height="256"></div>${strip("#FFFFFF")}${strip("#202124")}</section>`;
};
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:0;padding:24px;background:#E9E8E4;font:600 22px system-ui,sans-serif;color:#222}
  main{display:grid;grid-template-columns:repeat(4,1fr);gap:18px}
  section{background:#F6F5F2;border-radius:16px;padding:16px;display:flex;flex-direction:column;gap:12px}
  h2{margin:0;font-size:22px}
  .hero{display:grid;place-items:center;padding:4px 0}
  .strip{display:flex;align-items:center;justify-content:space-around;padding:22px 12px;border-radius:12px}
</style></head><body><main>${opts.map(card).join("")}</main></body></html>`;
const exe = fs
  .readdirSync(path.join(os.homedir(), ".cache/ms-playwright"))
  .filter((d) => d.startsWith("chromium-"))
  .map((d) => path.join(os.homedir(), ".cache/ms-playwright", d, "chrome-linux64/chrome"))
  .find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1320, height: 700 }, deviceScaleFactor: 2 });
await page.setContent(html);
await page.screenshot({ path: path.join(dir, "sheet.png"), fullPage: true });
await browser.close();
