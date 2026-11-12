import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Renders one decision comp per direction: the 128 icon on Chrome's 96px guide, a store
// listing tile, toolbars at 16px (light and dark), and the size run.
//   node design/logo/worlds/comps.mjs   (from the repo root)
import { chromium } from "playwright-core";
const dir = import.meta.dirname;
const out = path.resolve(dir, "../../../.impeccable/mocks/decision");
const cards = [
  ["pitstop", "assigned", "Pitstop", "Fix the word, back to writing."],
  ["flitter", "model-pick", "Flitter", "Spelling help that hovers, then darts off."],
  ["tracer", "challenger-oscilloscope", "Tracer", "Noisy words lock into clean ones."],
  ["canon", "canon", "Tidy", "Spelling and rewrites in any text box."],
];
const uri = (f) => `data:image/svg+xml;base64,${fs.readFileSync(path.join(dir, f)).toString("base64")}`;
const grey = (bg) => `<span style="width:16px;height:16px;border-radius:4px;background:${bg}"></span>`;
const exe = fs
  .readdirSync(path.join(os.homedir(), ".cache/ms-playwright"))
  .filter((d) => d.startsWith("chromium-"))
  .map((d) => path.join(os.homedir(), ".cache/ms-playwright", d, "chrome-linux64/chrome"))
  .find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1200, height: 675 } });
for (const [id, slot, name, line] of cards) {
  const big = uri(`${id}/logo.svg`),
    small = uri(`${id}/small.svg`);
  const toolbar = (bg, fg, ic) =>
    `<div class="bar" style="background:${bg}"><span class="url" style="background:${fg}"></span>${grey(ic)}${grey(ic)}<img src="${small}" width="16" height="16">${grey(ic)}</div>`;
  const listing = (bg, ink, sub) => `<div class="listing" style="background:${bg}">
    <img src="${big}" width="128" height="128" style="margin:-16px"><div><b style="color:${ink}">${name}</b><span style="color:${sub}">${line}</span><i style="color:${sub}">Extension · Productivity</i></div></div>`;
  const sizes = (bg) =>
    `<div class="sizes" style="background:${bg}">${[
      [small, 16],
      [small, 32],
      [big, 48],
      [big, 96],
    ]
      .map(([u, s]) => `<img src="${u}" width="${s}" height="${s}">`)
      .join("")}</div>`;
  await page.setContent(`<html><head><style>
    body{margin:0;width:1200px;height:675px;display:grid;grid-template-columns:420px 1fr;background:#ECEBE7;font:15px/1.35 system-ui,sans-serif}
    .hero{display:grid;place-items:center;background:repeating-conic-gradient(#e2e1dc 0 25%,#f7f7f4 0 50%) 0 0/24px 24px}
    .g{position:relative;width:384px;height:384px}.g img{display:block}.g i{position:absolute;inset:48px;border:2px dashed #e5484d}
    .side{display:flex;flex-direction:column;gap:18px;padding:36px}
    .listing{display:flex;align-items:center;gap:36px;padding:28px 32px;border-radius:14px}
    .listing div{display:flex;flex-direction:column;gap:4px}.listing b{font-size:22px}.listing i{font-style:normal;font-size:13px}
    .bars{display:grid;grid-template-columns:1fr 1fr;gap:18px}
    .bar{display:flex;align-items:center;gap:14px;padding:12px 16px;border-radius:12px}.url{flex:1;height:22px;border-radius:11px}
    .sizesrow{display:grid;grid-template-columns:1fr 1fr;gap:18px}
    .sizes{display:flex;align-items:flex-end;gap:22px;padding:18px;border-radius:12px}
  </style></head><body>
    <div class="hero"><div class="g"><img src="${big}" width="384" height="384"><i></i></div></div>
    <div class="side">${listing("#FFFFFF", "#1f1f1f", "#5f6368")}${listing("#1F1F1F", "#E8EAED", "#9AA0A6")}
    <div class="bars">${toolbar("#F1F3F4", "#FFFFFF", "#C4C7C5")}${toolbar("#35363A", "#202124", "#5F6368")}</div>
    <div class="sizesrow">${sizes("#F6F6F3")}${sizes("#202124")}</div></div></body></html>`);
  await page.screenshot({ path: path.join(out, `${slot}.png`) });
}
await browser.close();
