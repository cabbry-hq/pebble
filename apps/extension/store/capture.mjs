import { execFileSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

// Chrome Web Store screenshots, taken from the built extension on store/scenes.html.
//   pnpm build && node store/capture.mjs [1 2 3 4 5 tiles]
// Shot 4 makes a real AI request with your local Codex login (~/.codex/auth.json).
// Captured at 2560x1600, then scaled to exactly 1280x800 (needs Python with Pillow).

const ROOT = path.resolve(import.meta.dirname, "..");
const EXT = path.join(ROOT, ".output/chrome-mv3");
const OUT = path.join(ROOT, "store");
const TYPES = { ".html": "text/html", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".png": "image/png" };
const server = http
  .createServer((req, res) => {
    const file = path.join(ROOT, decodeURIComponent(new URL(req.url, "http://x").pathname));
    if (!file.startsWith(ROOT) || !fs.existsSync(file)) return res.writeHead(404).end();
    res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  })
  .listen(8766);
const CHROMIUM = fs
  .readdirSync(path.join(os.homedir(), ".cache/ms-playwright"))
  .filter((d) => d.startsWith("chromium-"))
  .map((d) => path.join(os.homedir(), ".cache/ms-playwright", d, "chrome-linux64/chrome"))
  .find((p) => fs.existsSync(p));
const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), "pebble-store-")), {
  executablePath: CHROMIUM,
  headless: !process.env.HEADED,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, "--hide-scrollbars"],
  // Laid out at 1024x640 and drawn at 2.5x: the UI comes out 25% larger than
  // life, so it still reads once the store shows it at 640x400.
  viewport: { width: 1024, height: 640 },
  deviceScaleFactor: 2.5,
  colorScheme: "light",
});
/** Writes extension settings, through the background worker (woken if it went idle). */
const setStored = async (values) => {
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  await sw.evaluate((v) => chrome.storage.local.set(v), values);
};
const auth = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".codex/auth.json"), "utf8")).tokens;
await setStored({
  provider: "chatgpt",
  writingMode: "replace",
  chatgptCredentials: {
    accessToken: auth.access_token,
    refreshToken: auth.refresh_token,
    idToken: auth.id_token,
    accountId: auth.account_id,
  },
  // A second Style, as a writer might add one (the free version has room for two):
  // the default fixes mistakes and usually returns one version; this one offers a few.
  styles: [
    { id: "default", name: "Default", prompt: "Fix grammar mistakes" },
    {
      id: "versions",
      name: "A few ways",
      prompt: "Fix mistakes, then offer three versions: a light fix, a clearer one and a polished one.",
    },
  ],
});
const page = await ctx.newPage();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const open = async (scene, h, s) => {
  await page.goto(`http://localhost:8766/store/scenes.html?${new URLSearchParams({ scene, h, s })}`);
  await page.evaluate(() => document.fonts.ready);
  await page.click("#field");
  // Out of the way: a pointer left over the Island would highlight what's under it.
  await page.mouse.move(0, 0);
  await wait(900); // the content script mounts lazily
};
/**
 * Put `text` in the field with the caret at its end, without the Island
 * reacting. The Island opens at the caret, so texts that open a wide one end
 * on a fresh line: it then starts at the field's left edge and fits the window.
 */
const preset = async (text) => {
  await page.evaluate((t) => {
    const f = document.getElementById("field");
    f.value = t;
    f.setSelectionRange(t.length, t.length);
  }, text);
  await page.keyboard.press("Escape");
};
/**
 * Waits until nothing in Pebble's shadow root (the Island, the Marks) is
 * mid-animation, so no underline or pill is caught half-drawn. Endless
 * animations (a loading shimmer) don't count.
 */
const settle = async () => {
  for (let calm = 0, i = 0; calm < 3 && i < 60; i++) {
    await wait(100);
    const moving = await page.evaluate(
      () =>
        (document.querySelector("pebble-island")?.shadowRoot?.getAnimations() ?? []).filter(
          (a) => a.playState === "running" && a.effect?.getComputedTiming().iterations !== Infinity,
        ).length,
    );
    calm = moving ? 0 : calm + 1;
  }
};
/** Puts the caret inside `word` (after its second letter), which opens that underline's fixes. */
const caretInto = async (word) => {
  await page.evaluate((w) => {
    const f = document.getElementById("field");
    const at = f.value.indexOf(w) + 2;
    f.setSelectionRange(at, at);
  }, word);
};
const untilRewrites = async () => {
  for (let i = 0; i < 80; i++) {
    await wait(300);
    const done = await page.evaluate(
      () =>
        !!document
          .querySelector("pebble-island")
          ?.shadowRoot?.querySelector("[aria-label=Rewrites]:not([aria-busy=true])"),
    );
    if (done) return settle();
  }
  throw new Error("no Rewrites");
};
const save = async (n) => {
  const raw = path.join(os.tmpdir(), `pebble-store-${n}.png`);
  await settle();
  await page.screenshot({ path: raw });
  const out = path.join(OUT, `screenshot-${n}.png`);
  execFileSync("python3", [
    "-c",
    `from PIL import Image\nImage.open(${JSON.stringify(raw)}).convert("RGB").resize((1280, 800), Image.LANCZOS).save(${JSON.stringify(out)})`,
  ]);
  console.log("saved", path.relative(ROOT, out));
};

const DOC =
  "the new design is almost finished but we still need to test it on smaller screens. i think we can ship it next week if every thing goes well\n";
const shots = {
  async 1() {
    await open(
      "mail",
      "Fix a word without leaving the keyboard",
      "Suggestions appear under the word you’re typing. Tab picks one, Enter puts it in.",
    );
    await preset("Hi Sam,\n\nThanks for sending the notes over. I’ll be a few minutes late on Thursday. Did you ");
    await page.keyboard.type("recieve", { delay: 60 });
    await wait(700);
    await page.keyboard.press("Tab");
    await wait(700);
  },
  async 2() {
    await open(
      "mail",
      "Catch the slips you missed",
      "Misspellings and grammar slips are underlined. Checked on your computer; nothing is sent.",
    );
    await preset(
      "Hi Sam,\n\nThe slides look great. I’ll send them to the whole team tommorow, but I want to check there numbers first.",
    );
    // Set without typing, so it's checked as a whole: tell the page it changed.
    await page.evaluate(() => document.getElementById("field").dispatchEvent(new Event("input", { bubbles: true })));
    await wait(2500);
    await settle();
    await caretInto("there numbers");
    await wait(600);
  },
  async 3() {
    await open(
      "chat",
      "Finish long words as you type",
      "Start a word and Pebble offers the rest. Instant and offline: spelling is checked on your computer.",
    );
    await preset("Yes! It was really ");
    await page.keyboard.type("interes", { delay: 60 });
    await wait(900);
  },
  async 4() {
    await open(
      "doc",
      "Hold Alt and pick a version",
      "A short hold sends your text to your own ChatGPT or OpenRouter account. The words each version changed are marked.",
    );
    await setStored({ defaultStyleId: "versions" });
    await preset(DOC);
    await page.keyboard.down("Alt");
    await untilRewrites();
    await setStored({ defaultStyleId: "default" });
  },
  async 5() {
    await open("mail", "Or say what you want", "Tap Alt and type an instruction: shorter, friendlier, more formal.");
    await preset("hey sam, cant make thursday sorry. something came up at work. can we do friday instead\n\n");
    await page.keyboard.down("Alt");
    await wait(40);
    await page.keyboard.up("Alt");
    await wait(500);
    await page.keyboard.type("make it polite and a bit more formal", { delay: 25 });
    await wait(700);
  },
};

/** The promo tiles: same page at their own size, drawn at 2.5x and scaled down. */
const tile = async (name, width, height, scale = 1) => {
  await page.setViewportSize({ width: width / scale, height: height / scale });
  await page.goto(`http://localhost:8766/store/scenes.html?tile=${name}`);
  await page.evaluate(() => document.fonts.ready);
  if (name === "marquee") {
    await page.click("#field");
    await wait(900);
    await preset("Sorry for the late reply! Did you\n");
    await page.keyboard.type("recieve", { delay: 60 });
    await wait(700);
    await page.keyboard.press("Tab");
    await wait(700);
    await settle();
  }
  const raw = path.join(os.tmpdir(), `pebble-store-${name}.png`);
  await page.screenshot({ path: raw });
  const out = path.join(OUT, `promo-${name}-${width}x${height}.png`);
  execFileSync("python3", [
    "-c",
    `from PIL import Image\nImage.open(${JSON.stringify(raw)}).convert("RGB").resize((${width}, ${height}), Image.LANCZOS).save(${JSON.stringify(out)})`,
  ]);
  console.log("saved", path.relative(ROOT, out));
  await page.setViewportSize({ width: 1024, height: 640 });
};

const want = process.argv.slice(2);
for (const [n, run] of Object.entries(shots)) {
  if (want.length && !want.includes(n)) continue;
  await run();
  await save(n);
  await page.keyboard.up("Alt");
}
if (!want.length || want.includes("tiles")) {
  await tile("small", 440, 280);
  await tile("marquee", 1400, 560, 1.25);
}
await ctx.close();
server.close();
