import fs from "node:fs";
import os from "node:os";
import path from "node:path";
// Writes the pebble in several blues (pebble/blues/<id>/{logo,small}.svg) and renders blues.png.
//   node design/logo/islands/pebble/blues.mjs   (from the repo root)
import { chromium } from "playwright-core";
const dir = import.meta.dirname;
// [id, label, top-left, bottom-right, shadow]
const blues = [
  ["now", "1", "#A6EBD8", "#5AA6F2", "#1E4E86"],
  ["sky", "2", "#A9DCFF", "#3E8EF7", "#163F8A"],
  ["lagoon", "3", "#86E4F7", "#2196DB", "#0C4A78"],
  ["periwinkle", "4", "#C2CCFF", "#6F7FF2", "#2A2F8A"],
  ["deep", "5", "#4F8DF0", "#1D3C96", "#08143F"],
  ["ice", "6", "#D6ECFF", "#86B9EE", "#2A5A8F"],
];
const svg = ([, , a, b, sh], small) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient>
    <linearGradient id="peb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#EEF4F9"/></linearGradient>
    <linearGradient id="band" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${b}" stop-opacity="0"/><stop offset=".5" stop-color="${b}" stop-opacity=".2"/><stop offset="1" stop-color="${b}" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="c"><rect x="32" y="40" width="64" height="44" rx="22"/></clipPath>
    <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter>
  </defs>
  <g${small ? ' transform="translate(64 64) scale(1.25) translate(-64 -64)"' : ""}>
  <rect x="16" y="16" width="96" height="96" rx="26" fill="url(#bg)"/>
  <ellipse cx="64" cy="94" rx="26" ry="4.5" fill="${sh}" fill-opacity=".3" filter="url(#soft)"/>
  <g transform="rotate(-10 64 62)">
    <rect x="32" y="40" width="64" height="44" rx="22" fill="url(#peb)"/>
    <g clip-path="url(#c)"><rect x="40" y="30" width="22" height="64" fill="url(#band)" transform="rotate(20 51 62)"/></g>
  </g>
  </g>
</svg>
`;
for (const b of blues) {
  fs.mkdirSync(path.join(dir, "blues", b[0]), { recursive: true });
  fs.writeFileSync(path.join(dir, "blues", b[0], "logo.svg"), svg(b, false));
  fs.writeFileSync(path.join(dir, "blues", b[0], "small.svg"), svg(b, true));
}
const uri = (s) => `data:image/svg+xml;base64,${Buffer.from(s).toString("base64")}`;
const card = (b) => {
  const big = uri(svg(b, false)),
    small = uri(svg(b, true));
  const strip = (bg) =>
    `<div class="strip" style="background:${bg}"><img src="${big}" width="96" height="96" style="margin:-12px"><img src="${small}" width="32" height="32"><img src="${small}" width="16" height="16"></div>`;
  return `<section><h2>${b[1]}</h2><img src="${big}" width="200" height="200" style="margin:-20px auto">${strip("#FFFFFF")}${strip("#202124")}</section>`;
};
const html = `<!doctype html><html><head><meta charset="utf-8"><style>
  body{margin:0;padding:22px;background:#E9E8E4;font:600 20px system-ui,sans-serif;color:#222}
  main{display:grid;grid-template-columns:repeat(6,1fr);gap:14px}
  section{background:#F6F5F2;border-radius:14px;padding:14px;display:flex;flex-direction:column;gap:22px}
  h2{margin:0}
  .strip{display:flex;align-items:center;justify-content:space-around;padding:18px 8px;border-radius:10px}
</style></head><body><main>${blues.map(card).join("")}</main></body></html>`;
const exe = fs
  .readdirSync(path.join(os.homedir(), ".cache/ms-playwright"))
  .filter((d) => d.startsWith("chromium-"))
  .map((d) => path.join(os.homedir(), ".cache/ms-playwright", d, "chrome-linux64/chrome"))
  .find((p) => fs.existsSync(p));
const browser = await chromium.launch({ executablePath: exe });
const page = await browser.newPage({ viewport: { width: 1440, height: 600 }, deviceScaleFactor: 2 });
await page.setContent(html);
await page.screenshot({ path: path.join(dir, "blues.png"), fullPage: true });
await browser.close();
