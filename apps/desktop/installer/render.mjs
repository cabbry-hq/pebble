// Draws the installers' art into src-tauri/installer/: the Windows installer's side panel (its
// first and last pages) and header (the pages between), and the Mac disk image's window.
//   node apps/desktop/installer/render.mjs
// Uses the extension's playwright-core and Playwright's Chromium, as design/logo/render.mjs does.
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

const here = import.meta.dirname;
const out = path.join(here, "../src-tauri/installer");
const { chromium } = createRequire(path.join(here, "../../extension/package.json"))("playwright-core");

const cache = path.join(os.homedir(), ".cache/ms-playwright");
const exe = fs
  .readdirSync(cache)
  .filter((d) => d.startsWith("chromium-"))
  .map((d) => path.join(cache, d, "chrome-linux64/chrome"))
  .find((p) => fs.existsSync(p));
const font = fs
  .readFileSync(path.join(here, "../node_modules/@fontsource-variable/geist/files/geist-latin-wght-normal.woff2"))
  .toString("base64");
const icon = fs.readFileSync(path.join(here, "../../../design/logo/final/logo.svg")).toString("base64");

// The pebble from the icon, without its square: white, tilted, over its own soft shadow.
const pebble = (width) => `
<svg width="${width}" viewBox="24 30 80 72" style="display:block;overflow:visible">
  <defs>
    <linearGradient id="peb" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF"/><stop offset="1" stop-color="#EEF4F9"/></linearGradient>
    <linearGradient id="band" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#1D3C96" stop-opacity="0"/><stop offset=".5" stop-color="#1D3C96" stop-opacity=".2"/><stop offset="1" stop-color="#1D3C96" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="c"><rect x="32" y="40" width="64" height="44" rx="22"/></clipPath>
    <filter id="soft" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4"/></filter>
  </defs>
  <ellipse cx="64" cy="94" rx="26" ry="4.5" fill="#08143F" fill-opacity=".3" filter="url(#soft)"/>
  <g transform="rotate(-10 64 62)">
    <rect x="32" y="40" width="64" height="44" rx="22" fill="url(#peb)"/>
    <g clip-path="url(#c)"><rect x="40" y="30" width="22" height="64" fill="url(#band)" transform="rotate(20 51 62)"/></g>
  </g>
</svg>`;

const page = (width, height, body) => `<!doctype html><html><head><style>
  @font-face { font-family: Geist; src: url(data:font/woff2;base64,${font}) format("woff2"); font-weight: 100 900; }
  html, body { margin: 0; width: ${width}px; height: ${height}px; overflow: hidden; font-family: Geist; -webkit-font-smoothing: antialiased; }
</style></head><body>${body}</body></html>`;

const art = {
  // 164x314, beside the welcome and finish text. The icon's blue, the pebble and the name.
  "nsis-sidebar": [
    164,
    314,
    `<div style="height:100%;background:linear-gradient(160deg,#4F8DF0,#1D3C96);display:flex;flex-direction:column;align-items:center;padding-top:96px;box-sizing:border-box">
      ${pebble(96)}
      <div style="margin-top:22px;color:#fff;font-size:24px;font-weight:550;letter-spacing:-0.02em">Pebble</div>
    </div>`,
  ],
  // 150x57, at the left of each page's white title band; the page's title sits to its right.
  "nsis-header": [
    150,
    57,
    `<div style="height:100%;background:#fff;display:flex;align-items:center;padding-left:6px">
      <img src="data:image/svg+xml;base64,${icon}" width="56" height="56">
    </div>`,
  ],
  // The disk image's window, 660x400. Finder puts Pebble at (180, 170) and Applications at
  // (480, 170), 128px icons, and draws their names in near-black whatever the Mac's appearance,
  // so the ground stays light.
  "dmg-background": [
    660,
    400,
    `<div style="position:relative;height:100%;background:linear-gradient(180deg,#F7F9FD,#EBF0F8)">
      <svg width="660" height="400" style="position:absolute;inset:0">
        <path d="M272 170 H372" stroke="#3A6DD6" stroke-width="3" stroke-linecap="round" stroke-dasharray="0.1 10"/>
        <path d="M378 160 L390 170 L378 180" fill="none" stroke="#3A6DD6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
      <div style="position:absolute;left:0;right:0;top:300px;text-align:center;color:#3B4352;font-size:15px;font-weight:500;letter-spacing:-0.01em">
        Drag Pebble to Applications
      </div>
    </div>`,
  ],
};

// NSIS reads only BMP: 24 bits, rows bottom up, each padded to 4 bytes.
function bmp({ width, height, data }) {
  const row = Math.ceil((width * 3) / 4) * 4;
  const file = Buffer.alloc(54 + row * height);
  file.write("BM", 0);
  file.writeUInt32LE(file.length, 2);
  file.writeUInt32LE(54, 10);
  file.writeUInt32LE(40, 14);
  file.writeInt32LE(width, 18);
  file.writeInt32LE(height, 22);
  file.writeUInt16LE(1, 26);
  file.writeUInt16LE(24, 28);
  file.writeUInt32LE(row * height, 34);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = 54 + (height - 1 - y) * row + x * 3;
      file[to] = data[from + 2];
      file[to + 1] = data[from + 1];
      file[to + 2] = data[from];
    }
  }
  return file;
}

// A pHYs chunk after the header, so the Mac draws the 1320x800 picture at 660x400 points.
// 5672 pixels a metre is 144.07 dpi: the 5669 that 144 rounds to reads as just under it.
function retina(png) {
  const body = Buffer.alloc(13);
  body.write("pHYs", 0);
  body.writeUInt32BE(5672, 4);
  body.writeUInt32BE(5672, 8);
  body[12] = 1;
  const chunk = Buffer.alloc(21);
  chunk.writeUInt32BE(9, 0);
  body.copy(chunk, 4);
  chunk.writeUInt32BE(zlib.crc32(body), 17);
  const end = 8 + 25; // the signature, then IHDR
  return Buffer.concat([png.subarray(0, end), chunk, png.subarray(end)]);
}

const browser = await chromium.launch({ executablePath: exe });
fs.mkdirSync(out, { recursive: true });
for (const [name, [width, height, body]] of Object.entries(art)) {
  const mac = name === "dmg-background";
  const tab = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: mac ? 2 : 1 });
  await tab.setContent(page(width, height, body));
  await tab.evaluate(() => document.fonts.ready);
  if (mac) {
    fs.writeFileSync(path.join(out, `${name}.png`), retina(await tab.screenshot()));
  } else {
    // The screenshot's pixels, read back through a canvas.
    const png = (await tab.screenshot()).toString("base64");
    const data = await tab.evaluate(async (src) => {
      const img = new Image();
      img.src = `data:image/png;base64,${src}`;
      await img.decode();
      const canvas = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
      const g = canvas.getContext("2d");
      g.drawImage(img, 0, 0);
      return [...g.getImageData(0, 0, img.width, img.height).data];
    }, png);
    fs.writeFileSync(path.join(out, `${name}.bmp`), bmp({ width, height, data }));
  }
  await tab.close();
}
await browser.close();
