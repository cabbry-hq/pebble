import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Builds sheet.html (all four options at real sizes) and renders sheet.png.
//   node design/logo/options/sheet.mjs
import { chromium } from "playwright-core";
const dir = import.meta.dirname;
const opts = [
  ["1-refit", "1 · Refit", "Today's mark, shrunk to the 96px tile with 16px padding. Least change."],
  ["2-float", "2 · Float", "No tile: the Island floating above the caret, as it does on a page."],
  ["3-circle", "3 · Circle", "Today's mark on a 112px disc, the size Chrome gives round icons."],
  ["4-smooth", "4 · Smooth", "A spelling squiggle that straightens out and ends at the caret."],
];
const uri = (f) => `data:image/svg+xml;base64,${fs.readFileSync(path.join(dir, f)).toString("base64")}`;
const card = ([id, name, note]) => {
  const big = uri(`${id}/logo.svg`),
    small = uri(`${id}/small.svg`);
  const sizes = (bg, fg) => `<div class="sizes" style="background:${bg};color:${fg}">
      <figure><img src="${small}" width="16" height="16"><figcaption>16</figcaption></figure>
      <figure><img src="${small}" width="32" height="32"><figcaption>32</figcaption></figure>
      <figure><img src="${big}" width="48" height="48"><figcaption>48</figcaption></figure>
      <figure><img src="${big}" width="128" height="128"><figcaption>128</figcaption></figure></div>`;
  return `<section><h2>${name}</h2><p>${note}</p>
    <div class="guide"><img src="${big}" width="256" height="256"><i></i></div>
    ${sizes("#f3f3f1", "#555")}${sizes("#202124", "#aaa")}</section>`;
};
const html = `<!doctype html><html><head><meta charset="utf-8"><title>Icon options</title><style>
  body{margin:0;padding:28px;background:#e7e7e4;font:14px/1.4 system-ui,sans-serif;color:#222}
  main{display:grid;grid-template-columns:repeat(4,1fr);gap:20px}
  section{background:#fff;border-radius:16px;padding:18px;display:flex;flex-direction:column;gap:12px}
  h2{margin:0;font-size:17px} p{margin:0;color:#555;min-height:40px}
  .guide{position:relative;width:256px;height:256px;margin:0 auto;background:repeating-conic-gradient(#eee 0 25%,#fff 0 50%) 0 0/16px 16px;border-radius:6px}
  .guide img{display:block}
  .guide i{position:absolute;inset:32px;border:1.5px dashed #e5484d;border-radius:2px;pointer-events:none}
  .sizes{display:flex;align-items:flex-end;justify-content:space-around;padding:16px 10px 10px;border-radius:10px}
  figure{margin:0;display:flex;flex-direction:column;align-items:center;gap:6px}
  figcaption{font-size:11px}
  footer{margin-top:14px;color:#555}
</style></head><body><main>${opts.map(card).join("")}</main>
<footer>Red dashes: Chrome's 96×96 artwork area inside the 128 icon (16px transparent padding). 16 and 32 are the toolbar sizes and fill their square; 48 and 128 keep the padding.</footer></body></html>`;
fs.writeFileSync(path.join(dir, "sheet.html"), html);
const exe = fs
  .readdirSync(path.join(os.homedir(), ".cache/ms-playwright"))
  .filter((d) => d.startsWith("chromium-"))
  .map((d) => path.join(os.homedir(), ".cache/ms-playwright", d, "chrome-linux64/chrome"))
  .find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1320, height: 800 }, deviceScaleFactor: 2 });
await page.setContent(html);
await page.screenshot({ path: path.join(dir, "sheet.png"), fullPage: true });
await browser.close();
