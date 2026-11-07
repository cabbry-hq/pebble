import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

// End-to-end check of the built extension in Playwright's Chromium.
//   pnpm build && pnpm e2e [words] [ai] [pages]
// "ai" signs in with your local Codex login (~/.codex/auth.json) inside a
// throwaway profile, and makes real requests on your ChatGPT plan.
// Screenshots land in .output/e2e/.

const ROOT = path.resolve(import.meta.dirname, "..");
const EXT = path.join(ROOT, ".output/chrome-mv3");
const SHOTS = path.join(ROOT, ".output/e2e");
fs.mkdirSync(SHOTS, { recursive: true });
const profile = fs.mkdtempSync(path.join(os.tmpdir(), "pebble-e2e-"));
const bench = fs.readFileSync(path.join(import.meta.dirname, "bench.html"));
const server = http.createServer((_, res) => res.end(bench)).listen(8765);
const CHROMIUM =
  process.env.CHROMIUM ??
  fs
    .readdirSync(path.join(os.homedir(), ".cache/ms-playwright"))
    .filter((d) => d.startsWith("chromium-"))
    .map((d) => path.join(os.homedir(), ".cache/ms-playwright", d, "chrome-linux64/chrome"))
    .find((p) => fs.existsSync(p));
const ctx = await chromium.launchPersistentContext(profile, {
  executablePath: CHROMIUM,
  headless: !process.env.HEADED,
  args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  viewport: { width: 900, height: 760 },
  deviceScaleFactor: 2,
});
const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
const extId = new URL(sw.url()).host;
const log = (...a) => console.log(...a);
const page = await ctx.newPage();
page.on("console", (m) => m.type() === "error" && log("  [page error]", m.text()));
page.on("pageerror", (e) => log("  [pageerror]", e.message));
await page.goto("http://localhost:8765/");

// A view that has faded out can stay in the DOM a while (see Slot's
// data-leaving), so the text is read from the live view only.
const island = () =>
  page.evaluate(() => {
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
const rewritesSettled = async (ms = 20000) => {
  const probe = `(() => { const all = document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".island") ?? []; const el = all[all.length - 1]; return !!el && !!el.querySelector("[data-rewrite]") && !el.querySelector("textarea"); })()`;
  for (let t = 0; t < ms && !(await page.evaluate(probe)); t += 100) await wait(100);
};
// Tab cycles through the Rewrites showing and wraps; Shift+Tab goes back. Focus stays in the field.
const tabCycle = async (label, fieldId) => {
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
const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const steps = process.argv.slice(2);
const want = (s) => !steps.length || steps.includes(s);

// First, on a page no other step has touched.
if (want("outside")) {
  // Light dismiss: a press outside the Island closes it, the writer's own field included.
  // Shown means seen (opacity above 0). Polled: headless draws the Island's
  // backdrop blur in software, so fades take several times longer than on screen.
  const seen = () =>
    page.evaluate(() =>
      [...(document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".island") ?? [])].some(
        (el) => Number(getComputedStyle(el).opacity) > 0,
      ),
    );
  const expectShown = async (label, shown) => {
    await wait(150);
    for (let t = 0; t < 2000 && (await seen()) !== shown; t += 100) await wait(100);
    const text = (await seen()) ? (await island())?.text : undefined;
    log(`${label}:`, text ?? "(hidden)");
    if (!!text !== shown) throw new Error(`${label}: expected the Island ${shown ? "shown" : "hidden"}`);
  };
  const composer = async () => {
    await page.keyboard.down("Alt");
    await wait(40);
    await page.keyboard.up("Alt");
    await expectShown("composer open", true);
  };
  await page.click("#ta");
  await page.fill("#ta", "");
  await wait(300);
  await composer();
  await page.click("#ta");
  await expectShown("composer, press in the field", false);
  await composer();
  await page.click("h3");
  await expectShown("composer, press on the page", false);
  // Candidates stay while the caret stays in their word, and go when it leaves.
  await page.click("#ta");
  await page.keyboard.type("becuase", { delay: 30 });
  await expectShown("candidates", true);
  const box = await page.locator("#ta").boundingBox();
  await page.mouse.click(box.x + box.width - 8, box.y + box.height - 8); // past the end: same word
  await expectShown("candidates, press at the word's end", true);
  await page.click("h3");
  await expectShown("candidates, press on the page", false);
  await page.fill("#ta", "");
}

if (want("autoselect")) {
  // "Select the first suggestion": the first Candidate is picked as it shows, Enter takes it.
  await sw.evaluate(() => chrome.storage.local.set({ autoSelectFirst: true }));
  const picked = () =>
    page.evaluate(() =>
      [...document.querySelector("pebble-island").shadowRoot.querySelectorAll("[role=option]")].findIndex(
        (o) => o.getAttribute("aria-selected") === "true",
      ),
    );
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("go becuase", { delay: 30 });
  await wait(600);
  log("autoselect island:", (await island())?.text, "| picked:", await picked());
  if ((await picked()) !== 0) throw new Error("autoselect: the first Candidate should be picked");
  await page.keyboard.press("Enter");
  await wait(300);
  const after = await page.inputValue("#ta");
  log("autoselect after Enter:", JSON.stringify(after));
  if (after !== "go because") throw new Error("autoselect: Enter should take the first Candidate");
  await page.keyboard.type(" tommorow", { delay: 30 });
  await wait(600);
  await page.keyboard.press("Tab");
  await wait(200);
  log("autoselect Tab picks:", await picked());
  if ((await picked()) !== 1) throw new Error("autoselect: Tab should move to the second Candidate");
  await page.keyboard.press("Escape");
  await sw.evaluate(() => chrome.storage.local.set({ autoSelectFirst: false }));
  await page.fill("#ta", "");
  await page.keyboard.type("go becuase", { delay: 30 });
  await wait(600);
  log("autoselect off, picked:", await picked());
  if ((await picked()) !== -1) throw new Error("autoselect off: nothing should be picked");
  await page.keyboard.press("Escape");
  await page.fill("#ta", "");
}

if (want("words")) {
  log("== textarea Candidates");
  await page.click("#ta");
  await page.keyboard.type("I relly want to go becuase", { delay: 40 });
  await wait(500);
  log("island:", await island());
  await shot("01-candidates");
  await page.keyboard.press("Tab");
  await wait(300);
  log("after Tab:", await island());
  await shot("02-pick-mode");
  await page.keyboard.press("Tab");
  await wait(250);
  await page.keyboard.press("Enter");
  await wait(300);
  log("textarea now:", JSON.stringify(await page.inputValue("#ta")), "island:", await island());

  log("== digit picks while typing");
  await page.keyboard.type(" tommorow", { delay: 40 });
  await wait(400);
  log("island:", await island());
  await page.keyboard.press("Tab");
  await page.keyboard.press("1");
  await wait(300);
  log("textarea now:", JSON.stringify(await page.inputValue("#ta")));

  log("== Space accepts and types");
  await page.keyboard.type(" freind", { delay: 40 });
  await wait(400);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.type("ok", { delay: 30 });
  await wait(300);
  log("textarea now:", JSON.stringify(await page.inputValue("#ta")));

  log("== Tab passes through when nothing to offer");
  await page.click("#in");
  await page.keyboard.type("hello", { delay: 30 });
  await wait(300);
  log("island:", await island());
  await page.keyboard.press("Tab");
  log("focused after Tab:", await page.evaluate(() => document.activeElement?.id));

  log("== Esc twice → learn");
  await page.click("#in");
  await page.keyboard.press("End");
  await page.keyboard.type(" Injamul", { delay: 40 });
  await wait(400);
  log("island:", await island());
  await page.keyboard.press("Escape");
  await wait(150);
  log("after Esc:", await island());
  await page.keyboard.press("Escape");
  await wait(350);
  log("after Esc Esc:", await island());
  await shot("03-learn");
  await page.keyboard.press("Enter");
  await wait(500);
  log("after Enter:", await island());
  const words = await sw.evaluate(() => chrome.storage.local.get("personalWords"));
  log("personal words:", JSON.stringify(words));

  log("== contenteditable");
  await page.click("#ce");
  await page.keyboard.type("This is definately rich text", { delay: 35 });
  await page.keyboard.press("Backspace"); // nothing
  await wait(100);
  for (const _ of "rich text") await page.keyboard.press("Backspace");
  await wait(400);
  log("island:", await island());
  await shot("04-contenteditable");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await wait(300);
  log("ce now:", JSON.stringify(await page.innerText("#ce")));

  log("== password ignored");
  await page.click("#pw");
  await page.keyboard.type("becuase", { delay: 30 });
  await wait(400);
  log("island:", await island());

  log("== near the bottom: flips above");
  await page.click("#bottom");
  await page.keyboard.type("recieve", { delay: 30 });
  await wait(500);
  const box = await page.locator("#bottom").boundingBox();
  log("island:", await island(), "field top:", Math.round(box.y));
  await shot("05-flip-top");
}

if (want("ai")) {
  const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
  await sw.evaluate(
    (t) =>
      chrome.storage.local.set({
        provider: "chatgpt",
        chatgptCredentials: {
          accessToken: t.access_token,
          refreshToken: t.refresh_token,
          idToken: t.id_token,
          accountId: t.account_id,
        },
      }),
    auth,
  );
  await page.reload();
  log("== Charge → Rewrites");
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("i relly want to go their tommorow but i dont no if i can make it", { delay: 5 });
  await page.keyboard.press("Escape");
  await page.keyboard.down("Alt");
  await wait(300);
  log("charging:", await island());
  await shot("06-charging");
  await wait(700);
  log("fired:", await island());
  await shot("07-working");
  await page.keyboard.up("Alt");
  for (let i = 0; i < 40; i++) {
    await wait(300);
    const s = await island();
    if (i === 8) await shot("08-streaming");
    if (s?.text.includes("to refine")) break;
  }
  log("rewrites:", await island());
  await shot("09-rewrites");
  await tabCycle("ai", "ta");
  await page.keyboard.press("ArrowDown");
  await wait(250);
  await shot("10-rewrites-highlight");
  await page.keyboard.press("2");
  await wait(300);
  log("textarea now:", JSON.stringify(await page.inputValue("#ta")));
  await page.keyboard.press("Escape"); // a number closes the list; this Esc finds it gone
  await wait(200);

  log("== Tap → Composer");
  await page.keyboard.down("Alt");
  await wait(150);
  await page.keyboard.up("Alt");
  await wait(400);
  log("composer:", await island());
  await shot("11-composer");
  await page.keyboard.type("make it sound excited", { delay: 15 });
  await shot("12-composer-typed");
  await page.keyboard.press("Enter");
  for (let i = 0; i < 40; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  log("rewrites:", await island());
  await shot("13-instructed");
  log("== Alt over Rewrites opens the Composer (no new request)");
  await page.keyboard.press("Escape");
  await wait(200);
  await page.keyboard.down("Alt");
  await wait(1000);
  await page.keyboard.up("Alt");
  for (let i = 0; i < 50; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  await page.keyboard.down("Alt");
  await wait(150);
  log("alt over rewrites:", (await island())?.text.slice(0, 60));
  await page.keyboard.up("Alt");
  await page.keyboard.press("Escape");
  await wait(200);
  log("== typing over Rewrites refines");
  await page.keyboard.type("shorter", { delay: 20 });
  await wait(300);
  log("composer:", await island());
  await shot("14-refine");
  await page.keyboard.press("Escape");
  await wait(300);
  log("after esc:", await island(), "focused:", await page.evaluate(() => document.activeElement?.id));
}

if (want("pages")) {
  for (const theme of ["light", "dark"]) {
    await sw.evaluate((t) => chrome.storage.local.set({ theme: t }), theme);
    const opts = await ctx.newPage();
    await opts.setViewportSize({ width: 1100, height: 820 });
    for (const id of ["general", "ai", "keyboard", "words"]) {
      await opts.goto(`chrome-extension://${extId}/options.html#/${id}`);
      await wait(900);
      log(`options ${id}:`, await opts.title(), "|", await opts.locator("h1").innerText());
      await opts.screenshot({ path: path.join(SHOTS, `20-options-${id}-${theme}.png`), fullPage: true });
    }
    await sw.evaluate(() =>
      chrome.storage.local.set({
        personalWords: [
          "Anthropic",
          "Bengali",
          "Dhaka",
          "Injamul",
          "Kubernetes",
          "Motion",
          "Nodeterm",
          "shadcn",
          "Tailwind",
          "Udvash",
          "WXT",
          "Zod",
          "Vercel",
        ],
      }),
    );
    await opts.goto(`chrome-extension://${extId}/options.html#/words`);
    await wait(700);
    await opts.screenshot({ path: path.join(SHOTS, `20-options-words-filled-${theme}.png`), fullPage: true });
    if (theme === "light") {
      // Router: URL state, old links, bad links.
      const at = async (hash) => {
        await opts.goto(`chrome-extension://${extId}/options.html${hash}`);
        await wait(500);
        return { url: new URL(opts.url()).hash, h1: await opts.locator("h1").innerText() };
      };
      await opts.evaluate(() => (location.hash = "ai"));
      await wait(500);
      log("router legacy #ai, open tab:", { url: new URL(opts.url()).hash, h1: await opts.locator("h1").innerText() });
      await opts.goto("about:blank");
      log("router legacy #keyboard, fresh load:", await at("#keyboard"));
      log("router root:", await at(""));
      log("router not found:", await at("#/nope"));
      log("router bad search:", await at("#/general?focus=nonsense"));
      await at("#/words?q=dha");
      log(
        "router ?q=dha shows:",
        await opts.locator("ul li").allInnerTexts(),
        "filter:",
        await opts.locator('input[placeholder="Filter"]').inputValue(),
      );
      await opts.locator('input[placeholder="Filter"]').fill("ka");
      await wait(300);
      log("router typing a filter writes:", new URL(opts.url()).hash);
      await at("#/general?focus=rewrites");
      log(
        "router focus=rewrites focused:",
        await opts.evaluate(() => document.activeElement?.getAttribute("role") ?? document.activeElement?.tagName),
      );
      await opts.screenshot({ path: path.join(SHOTS, `20-options-general-focus.png`) });
    }
    await sw.evaluate(() => chrome.storage.local.set({ personalWords: [] }));
    await opts.close();
    const pop = await ctx.newPage();
    await pop.setViewportSize({ width: 340, height: 480 });
    await pop.goto(`chrome-extension://${extId}/popup.html`);
    await wait(800);
    await pop.screenshot({ path: path.join(SHOTS, `21-popup-${theme}.png`) });
    await pop.close();
  }
  await sw.evaluate(() => chrome.storage.local.set({ theme: "system" }));
}

if (want("dark")) {
  await sw.evaluate(() => chrome.storage.local.set({ theme: "dark" }));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addStyleTag({
    content:
      "body{background:#111;color:#eee} textarea,input,[contenteditable]{background:#1b1b1b;color:#eee;border-color:#333}",
  });
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("we can meet tommorow", { delay: 30 });
  await wait(500);
  await page.keyboard.press("Tab");
  await wait(150);
  await shot("30-dark-pick");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  if (fs.existsSync(`${os.homedir()}/.codex/auth.json`)) {
    const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
    await sw.evaluate(
      (t) =>
        chrome.storage.local.set({
          provider: "chatgpt",
          chatgptCredentials: {
            accessToken: t.access_token,
            refreshToken: t.refresh_token,
            idToken: t.id_token,
            accountId: t.account_id,
          },
        }),
      auth,
    );
    await page.keyboard.down("Alt");
    await wait(450);
    await shot("31-dark-charging");
    await wait(450);
    await shot("32-dark-working");
    await page.keyboard.up("Alt");
    for (let i = 0; i < 50; i++) {
      await wait(300);
      if ((await island())?.text.includes("to refine")) break;
    }
    log("dark rewrites:", await island());
    await page.keyboard.press("ArrowDown");
    await wait(150);
    await shot("33-dark-rewrites");
  }
}

if (want("replace")) {
  // Replace with nothing selected must swap the whole box, even in an editor that
  // only learns the selection from selectionchange (ChatGPT's ProseMirror box).
  const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
  await sw.evaluate(
    (t) =>
      chrome.storage.local.set({
        provider: "chatgpt",
        writingMode: "replace",
        chatgptCredentials: {
          accessToken: t.access_token,
          refreshToken: t.refresh_token,
          idToken: t.id_token,
          accountId: t.account_id,
        },
      }),
    auth,
  );
  await page.click("#pm");
  await page.keyboard.type("are you sure abuot that", { delay: 10 });
  await page.keyboard.press("Escape");
  await page.keyboard.down("Alt");
  await wait(1300);
  await page.keyboard.up("Alt");
  for (let i = 0; i < 50; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  const options = (await island())?.text;
  await page.keyboard.press("1");
  await wait(300);
  log("rewrites:", options?.slice(0, 80));
  log("editor now:", JSON.stringify(await page.innerText("#pm")));
}

if (want("sheen")) {
  // The Composer opens with one sweep of the blue band, then it's gone.
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("we will meet soon", { delay: 10 });
  await page.keyboard.press("Escape");
  await page.keyboard.down("Alt");
  await wait(60);
  await page.keyboard.up("Alt");
  const swept = await page
    .waitForFunction(
      () => !!document.querySelector("pebble-island").shadowRoot.querySelector(".island-sheen-once"),
      null,
      { timeout: 2000 },
    )
    .then(
      () => true,
      () => false,
    );
  log("sheen on a fresh Composer:", swept);
  if (!swept) throw new Error("sheen: a fresh Composer should sweep the blue band");
  for (const [ms, step] of [
    [400, 400],
    [700, 300],
    [1500, 800],
  ]) {
    await wait(step);
    await shot(`50-sheen-${ms}`);
  }
  log(
    "sheen after 1.5s:",
    await page.evaluate(() => !!document.querySelector("pebble-island").shadowRoot.querySelector(".island-sheen-once")),
  );
}

if (want("composer-loader")) {
  // Sent from the Composer: the waiting pill opens already working; its loader must still morph.
  const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
  await sw.evaluate(
    (t) =>
      chrome.storage.local.set({
        provider: "chatgpt",
        chatgptCredentials: {
          accessToken: t.access_token,
          refreshToken: t.refresh_token,
          idToken: t.id_token,
          accountId: t.account_id,
        },
      }),
    auth,
  );
  await page.click("#ta");
  await page.fill("#ta", "are yous sure");
  await page.keyboard.press("End");
  await wait(800); // the Island mounts lazily on first focus
  await page.keyboard.down("Alt");
  await wait(60);
  await page.keyboard.up("Alt");
  await wait(400);
  log(
    "after tap:",
    (await island())?.text,
    "| focus:",
    await page.evaluate(() => {
      const a = document.activeElement;
      return (
        a?.tagName + (a?.shadowRoot?.activeElement ? " > " + a.shadowRoot.activeElement.tagName : "") + " #" + a?.id
      );
    }),
    "| page ta:",
    JSON.stringify(await page.inputValue("#ta")),
  );
  const ident = () =>
    page.evaluate(() => {
      const t = document.querySelector("pebble-island").shadowRoot.querySelector("textarea");
      if (!t) return "no textarea";
      t.dataset.seen = (Number(t.dataset.seen ?? 0) + 1).toString();
      return `seen=${t.dataset.seen} focused=${document.querySelector("pebble-island").shadowRoot.activeElement === t}`;
    });
  log("textarea now:", await ident());
  await wait(10);
  log("textarea +10ms:", await ident());
  await wait(2200);
  log("textarea +2.2s:", await ident());
  await page.keyboard.type("make it polite", { delay: 5 });
  await page.keyboard.press("Enter");
  await wait(250);
  log(
    "after send:",
    (await island())?.text,
    await page.evaluate(
      () => document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".island svg").length,
    ),
  );
  const sample = () =>
    page.evaluate(() => {
      const svg = document.querySelector("pebble-island")?.shadowRoot?.querySelector(".island svg");
      const path = svg?.querySelector("path");
      return svg ? `${getComputedStyle(svg).transform} | ${path?.getAttribute("d")?.slice(0, 24)}` : "no loader";
    });
  const a = await sample();
  await wait(400);
  const b = await sample();
  log("loader frame A:", a);
  log("loader frame B:", b);
  log(a !== b ? "OK: the loader is morphing" : "WRONG: the loader is frozen");
  await shot("51-composer-loader");
}

if (want("swap")) {
  // Left open after a Rewrite, the list swaps the next one in for it.
  const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
  await sw.evaluate(
    (t) =>
      chrome.storage.local.set({
        provider: "chatgpt",
        writingMode: "replace",
        closeRewritesAfter: [],
        chatgptCredentials: {
          accessToken: t.access_token,
          refreshToken: t.refresh_token,
          idToken: t.id_token,
          accountId: t.account_id,
        },
      }),
    auth,
  );
  const seen = () =>
    page.evaluate(() =>
      [...(document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".island") ?? [])].some(
        (el) => Number(getComputedStyle(el).opacity) > 0,
      ),
    );
  const texts = () =>
    page.evaluate(() =>
      [...document.querySelector("pebble-island").shadowRoot.querySelectorAll("[data-rewrite] .flex-1")].map((e) =>
        e.innerText.trim(),
      ),
    );
  // Headless draws the Island slowly: type the Instruction only once the Composer has focus.
  const composer = async () => {
    await page.keyboard.down("Alt");
    await wait(40);
    await page.keyboard.up("Alt");
    for (let t = 0; t < 2000; t += 50) {
      if (
        await page.evaluate(
          () => document.querySelector("pebble-island")?.shadowRoot?.activeElement?.tagName === "TEXTAREA",
        )
      )
        return;
      await wait(50);
    }
    throw new Error("swap: the Composer never took focus");
  };
  const charge = async () => {
    await page.keyboard.down("Alt");
    await wait(1300);
    await page.keyboard.up("Alt");
    for (let i = 0; i < 60; i++) {
      await wait(300);
      if ((await island())?.text.includes("to refine")) break;
    }
  };
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type(
    "before the text. hey so i was thinking we shoud maybe meet up tommorow if your free, let me no. after the text",
    { delay: 3 },
  );
  await page.keyboard.press("Escape");
  // Select the middle sentence: the swap must stay inside it.
  await page.evaluate(() => {
    const ta = document.getElementById("ta");
    const s = ta.value.indexOf("hey so");
    ta.setSelectionRange(s, ta.value.indexOf(" after"));
  });
  // Asked through the Composer for several, so there is something to swap.
  await composer();
  await page.keyboard.type("give three clearly different versions", { delay: 5 });
  await page.keyboard.press("Enter");
  for (let i = 0; i < 60; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  const list = await texts();
  log("swap rewrites:", list);
  // The row's Replace button follows "Close the rewrites after" (off here).
  await page.click("pebble-island >> [aria-label='Replace with Rewrite 1']");
  await wait(400);
  for (let t = 0; t < 2000 && !(await seen()); t += 100) await wait(100);
  const one = await page.inputValue("#ta");
  log("swap after 1:", JSON.stringify(one), "| island:", (await island())?.text.slice(0, 40));
  if (!one.includes(list[0]) || !(await seen())) throw new Error("swap: Replace should apply and keep the list open");
  if (list.length > 1) {
    await page.click("pebble-island >> [aria-label='Replace with Rewrite 2']");
    await wait(400);
    const two = await page.inputValue("#ta");
    log("swap after 2:", JSON.stringify(two));
    if (two !== one.replace(list[0], list[1])) throw new Error("swap: 2 should take 1's place");
  }
  await page.keyboard.press("Escape");
  await wait(300);
  // A rich editor (ProseMirror) with nothing selected: the whole box swaps.
  await page.click("#pm");
  await page.keyboard.type("hey so i was thinking we shoud meet up tommorow", { delay: 3 });
  await page.keyboard.press("Escape");
  await composer();
  await page.keyboard.type("give three clearly different versions", { delay: 5 });
  await page.keyboard.press("Enter");
  for (let i = 0; i < 60; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  const rich = await texts();
  await page.click("pebble-island >> [aria-label='Replace with Rewrite 1']");
  await wait(500);
  for (let t = 0; t < 2000 && !(await seen()); t += 100) await wait(100);
  log("rich after 1:", JSON.stringify(await page.innerText("#pm")), "| shown:", await seen());
  if (!(await seen())) throw new Error("swap: the list should stay open over the rich editor");
  if (rich.length > 1) {
    await page.click("pebble-island >> [aria-label='Replace with Rewrite 2']");
    await wait(500);
    const now = await page.innerText("#pm");
    log("rich after 2:", JSON.stringify(now));
    if (now.trim() !== rich[1]) throw new Error("swap: the rich box should hold only Rewrite 2");
  }
  await page.keyboard.press("Escape");
  await wait(300);
  await page.click("#ta");
  // A number (like Enter or a click on the Rewrite) closes the list even with the setting off.
  await page.fill("#ta", "i relly want to go their tommorow");
  await charge();
  await page.keyboard.press("1");
  for (let t = 0; t < 2000 && (await seen()); t += 100) await wait(100);
  log("number with the setting off:", JSON.stringify(await page.inputValue("#ta")), "| shown:", await seen());
  if (await seen()) throw new Error("swap: a number should always close the list");
  // With "Close after replacing" on, the Replace button closes it too.
  await sw.evaluate(() => chrome.storage.local.set({ closeRewritesAfter: ["replace"] }));
  await page.fill("#ta", "i relly want to go their tommorow");
  await charge();
  await page.click("pebble-island >> [aria-label='Replace with Rewrite 1']");
  for (let t = 0; t < 3000 && (await seen()); t += 100) await wait(100);
  log("close after replacing:", JSON.stringify(await page.inputValue("#ta")), "| shown:", await seen());
  if (await seen()) throw new Error("swap: with Close after replacing on, the list should close");
  await sw.evaluate(() => chrome.storage.local.set({ closeRewritesAfter: [] }));
  await page.fill("#ta", "");
}

if (want("empty")) {
  // An empty box: the Charge key opens the Composer to ask the AI to write.
  const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
  await sw.evaluate(
    (t) =>
      chrome.storage.local.set({
        provider: "chatgpt",
        writingMode: "replace",
        chatgptCredentials: {
          accessToken: t.access_token,
          refreshToken: t.refresh_token,
          idToken: t.id_token,
          accountId: t.account_id,
        },
      }),
    auth,
  );
  await page.click("#ta");
  await page.fill("#ta", "");
  await wait(800);
  await page.keyboard.down("Alt");
  await wait(1300); // a full hold: still the Composer, never a Charge
  await page.keyboard.up("Alt");
  await wait(300);
  log(
    "hold on empty:",
    (await island())?.text,
    "| placeholder:",
    await page.evaluate(
      () => document.querySelector("pebble-island").shadowRoot.querySelector("textarea")?.placeholder,
    ),
  );
  await page.keyboard.press("Escape");
  await wait(300);
  await page.keyboard.down("Alt");
  await wait(40);
  await page.keyboard.up("Alt");
  await wait(300);
  log("tap on empty:", (await island())?.text);
  await page.keyboard.type("a one-line thank you note to a teammate", { delay: 5 });
  await page.keyboard.press("Enter");
  for (let i = 0; i < 60; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  log("written:", (await island())?.text.slice(0, 100));
  await shot("52-empty-written");
  await page.keyboard.press("1");
  await wait(300);
  log("textarea now:", JSON.stringify(await page.inputValue("#ta")));
}

if (want("srcdoc")) {
  const frame = page.frameLocator("#srcdoc-ce");
  await frame.locator("body").click();
  await wait(900); // lazy mount inside the frame
  await page.keyboard.type("go becuase", { delay: 40 });
  await wait(700);
  const inFrame = page.frames().find((f) => f.url() === "about:srcdoc");
  log(
    "island in srcdoc frame:",
    await inFrame.evaluate(
      () =>
        document
          .querySelector("pebble-island")
          ?.shadowRoot?.querySelector(".island")
          ?.innerText.replace(/\s+/g, " ")
          .trim() ?? null,
    ),
  );
  await page.keyboard.press("Tab");
  await page.keyboard.press("1");
  await wait(300);
  log("srcdoc text:", JSON.stringify(await inFrame.evaluate(() => document.body.innerText)));
}

if (want("reselect")) {
  await page.click("#reselect");
  await wait(900);
  await page.keyboard.type("go becuase", { delay: 40 });
  await wait(1400); // past the editor's selection reset
  log("reselect island after 1.4s:", (await island())?.text ?? null);
  await page.keyboard.press("ArrowLeft");
  await wait(300);
  log("after a real caret move:", (await island())?.text ?? null);
}

if (want("pill")) {
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("go becuase", { delay: 25 });
  await wait(500);
  await page.keyboard.press("Tab");
  await wait(400);
  log(
    await page.evaluate(() => {
      const sr = document.querySelector("pebble-island").shadowRoot;
      return [...sr.querySelectorAll(".island [class*='pointer-events-none']")].map((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return `${el.className.slice(0, 70)} | ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} op=${cs.opacity} tf=${cs.transform} bg=${cs.backgroundColor}`;
      });
    }),
  );
}

if (want("morph")) {
  // Frames right after Alt goes down over the Candidate bar: the shell must keep its
  // shape (no stretched first frame), then spring to the Charge pill.
  if (fs.existsSync(`${os.homedir()}/.codex/auth.json`)) {
    const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
    await sw.evaluate(
      (t) =>
        chrome.storage.local.set({
          provider: "chatgpt",
          chatgptCredentials: {
            accessToken: t.access_token,
            refreshToken: t.refresh_token,
            idToken: t.id_token,
            accountId: t.account_id,
          },
        }),
      auth,
    );
  }
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("we will meet tommorow", { delay: 25 });
  await wait(500);
  const frames = [];
  const sample = async (label) => frames.push({ label, ...(await island()) });
  await sample("candidates");
  await page.keyboard.down("Alt");
  for (const ms of [0, 16, 33, 60, 120, 250, 500]) {
    await wait(ms === 0 ? 0 : 16);
    await sample(`alt+${ms}`);
    if (ms === 33) await shot("40-morph-early");
  }
  await shot("41-morph-charging");
  await wait(500);
  await shot("42-morph-working");
  await wait(450);
  await shot("42b-morph-sheen");
  await page.keyboard.up("Alt");
  for (const f of frames) log(f.label.padEnd(12), f.text?.slice(0, 28).padEnd(30), `x${f.x} y${f.y} ${f.w}×${f.h}`);
  for (let i = 0; i < 50; i++) {
    await wait(300);
    if ((await island())?.text.includes("refine")) break;
  }
  await wait(800);
  log(
    "rewrites settled:",
    JSON.stringify(await island()).slice(-60),
    "content:",
    await page.evaluate(() => {
      const sr = document.querySelector("pebble-island").shadowRoot;
      const r = sr.querySelector("[aria-label=Rewrites]").getBoundingClientRect();
      return `${Math.round(r.width)}x${Math.round(r.height)}`;
    }),
  );
  await shot("43-morph-rewrites");
  await page.keyboard.press("Escape");
  await wait(300);
}

if (want("reset")) {
  // Rewrites near the bottom open above the field; the next Candidate bar must
  // start fresh below the word, not where the Rewrites were.
  await page.click("#bottom");
  await page.fill("#bottom", "");
  await page.keyboard.type("this is a sentance near the botom", { delay: 10 });
  await page.keyboard.down("Alt");
  await wait(1000);
  await page.keyboard.up("Alt");
  for (let i = 0; i < 50; i++) {
    await wait(300);
    if ((await island())?.text.includes("refine")) break;
  }
  const r = await island();
  await page.keyboard.press("Escape");
  await wait(400);
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("go recieve", { delay: 25 });
  await wait(500);
  const c = await island();
  const ta = await page.locator("#ta").boundingBox();
  log(
    "rewrites box:",
    r && `y${r.y} h${r.h}`,
    "| candidates box:",
    c && `y${c.y}`,
    "| textarea top:",
    Math.round(ta.y),
    c && c.y > ta.y ? "OK (below the word)" : "WRONG",
  );
  await shot("44-reset");
}

if (want("anchor")) {
  // Rewrites, then the Composer over them, in a rich-text box: the Composer takes
  // focus, the box loses its caret, and the Island must stay where it opened.
  if (fs.existsSync(`${os.homedir()}/.codex/auth.json`)) {
    const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
    await sw.evaluate(
      (t) =>
        chrome.storage.local.set({
          provider: "chatgpt",
          chatgptCredentials: {
            accessToken: t.access_token,
            refreshToken: t.refresh_token,
            idToken: t.id_token,
            accountId: t.account_id,
          },
        }),
      auth,
    );
  }
  await page.click("#ce");
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Delete");
  await page.keyboard.type("are you sure about that?", { delay: 10 });
  await page.keyboard.press("Escape");
  await wait(300);
  await page.keyboard.down("Alt");
  await wait(1100);
  await page.keyboard.up("Alt");
  for (let i = 0; i < 50; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  await wait(600);
  const rewrites = await island();
  log("rewrites:", `x${rewrites?.x} y${rewrites?.y}`, rewrites?.text.slice(0, 40));
  await page.keyboard.down("Alt");
  await wait(40);
  await page.keyboard.up("Alt");
  await wait(700);
  // The newest shell's live view: the Rewrites may still be leaving.
  const composer = await page.evaluate(() => {
    const all = document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".island") ?? [];
    const el = all[all.length - 1];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const live = [...(el.firstElementChild?.children ?? [])].filter((slot) => !slot.hasAttribute("data-leaving"));
    const text = live.map((slot) => slot.innerText).join(" ");
    return { text: text.replace(/\s+/g, " ").trim(), x: Math.round(r.x), y: Math.round(r.y) };
  });
  log("composer:", `x${composer?.x} y${composer?.y}`, composer?.text.slice(0, 40));
  await shot("60-anchor-composer");
  if (!composer?.text.includes("Esc back")) throw new Error("anchor: the Composer did not open over the Rewrites");
  if (Math.abs(composer.x - rewrites.x) > 2 || Math.abs(composer.y - rewrites.y) > 2)
    throw new Error(`anchor: the Island moved from x${rewrites.x} y${rewrites.y} to x${composer.x} y${composer.y}`);
  // Refining shows the Style picker too, and the back hint is a button.
  if (!(await page.locator("pebble-island >> [data-style]").count()))
    throw new Error("anchor: the refining Composer should show the Style picker");
  await page.click("pebble-island >> button:has-text('back')");
  for (let i = 0; i < 20 && !(await island())?.text.includes("to refine"); i++) await wait(100);
  log("back clicked:", (await island())?.text.slice(-30));
  if (!(await island())?.text.includes("to refine"))
    throw new Error("anchor: clicking back should return to the Rewrites");
  // Ask for several, so Tab has a list to cycle through: typing over the
  // Rewrites opens the Composer with what's typed.
  await rewritesSettled();
  await page.keyboard.type("Give three clearly different versions", { delay: 20 });
  await wait(200);
  log(
    "instruction:",
    await page.evaluate(
      () =>
        [...document.querySelector("pebble-island").shadowRoot.querySelectorAll("[aria-label=Instruction]")].pop()
          ?.value,
    ),
  );
  await page.keyboard.press("Enter");
  await wait(500);
  await rewritesSettled(30000);
  await wait(300);
  await shot("65-three");
  await tabCycle("anchor", "ce");
  // Using a Rewrite with the list left open (its Replace button, setting off):
  // its number turns into a check.
  await sw.evaluate(() => chrome.storage.local.set({ closeRewritesAfter: [] }));
  await wait(300);
  await page.click("pebble-island >> [aria-label='Replace with Rewrite 1']");
  await wait(120);
  await shot("63-applied-mid");
  await wait(600);
  await shot("64-applied");
  const mark = await page.evaluate(() => {
    const all = document.querySelector("pebble-island").shadowRoot.querySelectorAll(".island");
    const cell = all[all.length - 1]?.querySelector("[data-rewrite='0'] .sr-only");
    return cell?.textContent ?? "(list closed)";
  });
  log("applied row shows:", mark);
  if (mark !== "Applied") throw new Error("anchor: the applied Rewrite should show a check");
  // The footer's hints are buttons: "to refine" opens the Composer, "close" closes the Island.
  const newest = (sel) =>
    page.evaluate(
      `(() => { const all = document.querySelector("pebble-island").shadowRoot.querySelectorAll(".island"); return !!all[all.length - 1]?.querySelector(${JSON.stringify(sel)}); })()`,
    );
  await page.click("pebble-island >> button:has-text('to refine')");
  for (let t = 0; t < 2000 && !(await newest("[aria-label=Instruction]")); t += 100) await wait(100);
  log("refine clicked:", (await newest("[aria-label=Instruction]")) ? "Composer open" : "no Composer");
  if (!(await newest("[aria-label=Instruction]")))
    throw new Error("anchor: clicking to refine should open the Composer");
  if (await newest(".island-sheen-once"))
    throw new Error("anchor: a Composer opened over the Rewrites should not sweep the blue band");
  await page.keyboard.press("Escape");
  await rewritesSettled();
  await page.click("pebble-island >> button:has-text('close')");
  let gone = false;
  for (let t = 0; t < 2000 && !gone; t += 100) {
    await wait(100);
    gone = !(await island());
  }
  log("close clicked:", gone ? "Island closed" : "still open");
  if (!gone) throw new Error("anchor: clicking close should close the Rewrites");
}

if (want("pagetheme")) {
  // "Match site": the Island follows the page's own look, not the OS.
  await sw.evaluate(() => chrome.storage.local.set({ theme: "page" }));
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("http://localhost:8765/");
  await page.addStyleTag({
    content:
      "html.night body{background:oklch(0.18 0.01 260);color:#eee} html.night textarea{background:transparent;color:#eee}",
  });
  const dark = () =>
    page.evaluate(() => {
      const sr = document.querySelector("pebble-island")?.shadowRoot;
      return sr?.querySelector(".island") ? !!sr.querySelector(".dark .island") : null;
    });
  const type = async (word) => {
    await page.click("#ta");
    await page.fill("#ta", "");
    await page.keyboard.type(word, { delay: 30 });
    await wait(500);
  };
  await type("we can meet tommorow");
  const light = await dark();
  await page.keyboard.press("Escape");
  // The site switches to dark with a class on <html> while the Field stays focused.
  await page.evaluate(() => document.documentElement.classList.add("night"));
  await wait(150);
  await type("see you tommorow");
  const night = await dark();
  await shot("50-page-dark");
  // OS dark, but the site itself stays light: the Island stays light.
  await page.keyboard.press("Escape");
  await page.evaluate(() => document.documentElement.classList.remove("night"));
  await page.emulateMedia({ colorScheme: "dark" });
  await wait(150);
  await type("it is definately");
  const osDarkSiteLight = await dark();
  log(
    "page theme: light page →",
    light === false ? "light OK" : `WRONG (${light})`,
    "| html.night →",
    night === true ? "dark OK" : `WRONG (${night})`,
    "| OS dark, light site →",
    osDarkSiteLight === false ? "light OK" : `WRONG (${osDarkSiteLight})`,
  );
  await page.keyboard.press("Escape");
  await page.emulateMedia({ colorScheme: "light" });
  await sw.evaluate(() => chrome.storage.local.set({ theme: "system" }));
}

if (want("pickblue")) {
  // The blue pill and its white text are one clipped layer: catch it mid-glide.
  for (const scheme of ["light", "dark"]) {
    await sw.evaluate((t) => chrome.storage.local.set({ theme: t }), scheme);
    await page.goto("http://localhost:8765/");
    if (scheme === "dark")
      await page.addStyleTag({
        content: "body{background:#0f0f0f;color:#eee} textarea{background:#121212;color:#eee;border-color:#303030}",
      });
    await page.click("#ta");
    await page.keyboard.type("I relly want to go becuase", { delay: 25 });
    await wait(500);
    await shot(`51-${scheme}-typing`);
    await page.keyboard.press("Tab");
    await wait(400);
    await shot(`52-${scheme}-picked`);
    await page.keyboard.press("Tab");
    await wait(70);
    await shot(`53-${scheme}-mid-glide`);
    await wait(400);
    await shot(`54-${scheme}-landed`);
    await page.keyboard.press("Escape");
  }
  await sw.evaluate(() => chrome.storage.local.set({ theme: "system" }));
}

if (want("snippets")) {
  // ;name offers the Snippet as a Candidate; picking it replaces the mark and the name.
  await sw.evaluate(() =>
    chrome.storage.local.set({
      snippets: [
        { id: "a", trigger: "addr", text: "221B Baker Street, London" },
        { id: "b", trigger: "add", text: "Adding this now" },
        { id: "c", trigger: "mail2", text: "second@example.com" },
      ],
    }),
  );
  await wait(300);
  for (const sel of ["#ta", "#ce"]) {
    await page.click(sel);
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await page.keyboard.type("Ship to ;addr", { delay: 40 });
    // The Island may still be morphing out of the last step's Candidates: wait for it to settle.
    let shown = null;
    for (let t = 0; t < 20 && !shown?.text.includes("221B"); t++) {
      await wait(100);
      shown = await island();
    }
    log(`snippets ${sel}:`, shown?.text);
    if (!shown?.text.includes(";addr") || !shown.text.includes("221B"))
      throw new Error("snippets: ;addr should offer the address");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    await wait(300);
    const text = await page.evaluate((s) => {
      const el = document.querySelector(s);
      return "value" in el ? el.value : el.innerText;
    }, sel);
    log(`snippets ${sel} after:`, JSON.stringify(text));
    if (text.trim() !== "Ship to 221B Baker Street, London")
      throw new Error(`snippets ${sel}: the mark and name should be replaced`);
    // Inside a word, the mark is just punctuation.
    await page.keyboard.type(" a;add", { delay: 40 });
    await wait(400);
    if ((await island())?.text.includes("Adding")) throw new Error("snippets: a;add should not offer a Snippet");
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    // Names take digits.
    await page.keyboard.type("to ;mail2", { delay: 40 });
    let digits = null;
    for (let t = 0; t < 20 && !digits?.text.includes("second@"); t++) {
      await wait(100);
      digits = await island();
    }
    if (!digits?.text.includes("second@")) throw new Error(`snippets ${sel}: ;mail2 should offer its text`);
    await page.keyboard.press("Escape");
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.press("Backspace");
    await wait(200);
  }
  // A page script writing ;addr and firing input itself never sees the Snippets.
  await page.click("#ta");
  await page.evaluate(() => {
    const ta = document.querySelector("#ta");
    ta.value = "Ship to ;addr";
    ta.setSelectionRange(ta.value.length, ta.value.length);
    ta.dispatchEvent(new InputEvent("input", { bubbles: true, data: "r", inputType: "insertText" }));
  });
  await wait(900);
  if ((await island())?.text.includes("221B")) throw new Error("snippets: untrusted input should not list Snippets");
  await page.fill("#ta", "");
  await sw.evaluate(() => chrome.storage.local.set({ snippets: [] }));
}

if (want("style")) {
  // The Composer shows the Style it'll use; Tab moves to the next one.
  await sw.evaluate(() =>
    chrome.storage.local.set({
      styles: [
        { id: "default", name: "Default", prompt: "Fix grammar" },
        { id: "casual", name: "Casual", prompt: "Keep it casual" },
        { id: "formal", name: "Formal", prompt: "Make it formal" },
      ],
      defaultStyleId: "default",
      license: { paid: false },
    }),
  );
  await wait(300);
  const chip = () =>
    page.evaluate(() =>
      document.querySelector("pebble-island")?.shadowRoot?.querySelector("[data-style]")?.getAttribute("data-style"),
    );
  const expectStyle = async (label, name) => {
    await wait(300);
    const now = await chip();
    log(`style ${label}:`, now);
    if (now !== name) throw new Error(`style ${label}: expected ${name}, got ${now}`);
  };
  await page.click("#ta");
  await page.fill("#ta", "hello there");
  await page.keyboard.down("Alt");
  await wait(40);
  await page.keyboard.up("Alt");
  await wait(300);
  await expectStyle("open", "Default");
  await page.keyboard.press("Tab");
  await expectStyle("Tab", "Casual");
  // Free: two Styles, so Tab comes back round to the first.
  await page.keyboard.press("Tab");
  await expectStyle("Tab again (free)", "Default");
  await page.keyboard.press("Shift+Tab");
  await expectStyle("Shift+Tab", "Casual");
  await page.keyboard.press("Escape");
  // Pro: all three, and the site's own Style first.
  await sw.evaluate(() =>
    chrome.storage.local.set({ license: { paid: true, source: "test" }, siteStyles: { localhost: "formal" } }),
  );
  await wait(300);
  await page.click("#ta");
  await page.keyboard.down("Alt");
  await wait(40);
  await page.keyboard.up("Alt");
  await wait(300);
  await expectStyle("Pro, site Style", "Formal");
  await page.keyboard.press("Tab");
  await expectStyle("Pro, Tab wraps", "Default");
  await page.keyboard.press("Escape");
  // From a Tip on Slack: Styles gives the site the Style a chat suits, adding
  // Casual from the starters when it isn't there; one already there is reused.
  const siteTip = async (site, kind) => {
    const opts = await ctx.newPage();
    await opts.goto(`chrome-extension://${extId}/options.html#/styles?site=${site}&kind=${kind}`);
    await wait(900);
    const got = await sw.evaluate(async () => chrome.storage.local.get(["styles", "siteStyles"]));
    await opts.close();
    return got;
  };
  await sw.evaluate(() => chrome.storage.local.set({ siteStyles: {} }));
  let got = await siteTip("app.slack.com", "chat");
  const casualId = got.siteStyles["app.slack.com"];
  log("style tip on Slack:", JSON.stringify(got.siteStyles), got.styles.map((s) => s.name).join(","));
  if (got.styles.find((s) => s.id === casualId)?.name !== "Casual")
    throw new Error("style tip: Slack should get Casual");
  await sw.evaluate(() =>
    chrome.storage.local.set({ styles: [{ id: "default", name: "Default", prompt: "Fix grammar" }] }),
  );
  got = await siteTip("mail.google.com", "email");
  const pro = got.styles.filter((s) => s.name === "Professional");
  log("style tip on Gmail:", JSON.stringify(got.siteStyles), got.styles.map((s) => s.name).join(","));
  if (pro.length !== 1 || got.siteStyles["mail.google.com"] !== pro[0].id)
    throw new Error("style tip: Gmail should get one Professional");
  got = await siteTip("mail.google.com", "email");
  if (got.styles.filter((s) => s.name === "Professional").length !== 1)
    throw new Error("style tip: a second visit adds nothing");
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: false }, siteStyles: {} }));
  await page.fill("#ta", "");
}

if (want("stylemenu")) {
  // The Style chip: switching names keeps the chip one line tall, a click opens
  // the list above the Island, a pick sets it and hands focus back to the
  // Composer, and Tab still moves on without the menu.
  await sw.evaluate(() =>
    chrome.storage.local.set({
      styles: [
        { id: "default", name: "Default", prompt: "Fix grammar" },
        { id: "pro", name: "Professional", prompt: "Make it professional" },
        { id: "formal", name: "Formal", prompt: "Make it formal" },
      ],
      defaultStyleId: "default",
      license: { paid: true, source: "test" },
      siteStyles: {},
    }),
  );
  await wait(300);
  const sr = "document.querySelector('pebble-island').shadowRoot";
  const chipBox = () =>
    page.evaluate(
      `(() => { const r = ${sr}.querySelector('[data-style]').getBoundingClientRect(); return { h: Math.round(r.height), name: ${sr}.querySelector('[data-style]').dataset.style }; })()`,
    );
  await page.click("#ta");
  await page.fill("#ta", "hello there");
  await page.keyboard.down("Alt");
  await wait(40);
  await page.keyboard.up("Alt");
  await wait(500);
  const before = await chipBox();
  await page.keyboard.press("Tab");
  const heights = [];
  for (let i = 0; i < 8; i++) {
    heights.push((await chipBox()).h);
    await wait(25);
  }
  const after = await chipBox();
  log("chip while switching:", before.name, "→", after.name, "heights", heights.join(","));
  if (after.name !== "Professional") throw new Error("stylemenu: Tab should move to Professional");
  if (heights.some((h) => h !== before.h))
    throw new Error(`stylemenu: the chip changed height while switching (${before.h} → ${heights.join(",")})`);
  await page.click("pebble-island >> [data-style]");
  for (
    let t = 0;
    t < 2000 && (await page.evaluate(`${sr}.querySelectorAll('[role=menuitemradio]').length`)) !== 3;
    t += 50
  )
    await wait(50);
  await wait(250); // the open animation
  const menu = await page.evaluate(`(() => {
    const root = ${sr};
    const items = [...root.querySelectorAll('[role=menuitemradio]')];
    if (items.length !== 3) return { items: items.map((i) => i.outerHTML.slice(0, 120)), onTop: false };
    const r = items[2].getBoundingClientRect();
    const hit = root.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return { items: items.map((i) => i.textContent + (i.getAttribute('aria-checked') === 'true' ? '*' : '')), onTop: !!hit && items[2].contains(hit) };
  })()`);
  log("menu:", JSON.stringify(menu));
  await shot("61-style-menu");
  if (!menu || menu.items.length !== 3 || !menu.items[1].endsWith("*"))
    throw new Error("stylemenu: the menu should list three Styles with Professional checked");
  if (!menu.onTop) throw new Error("stylemenu: the menu is under the Island or the page");
  await page.click("pebble-island >> [role=menuitemradio] >> text=Formal");
  // Headless draws the blur in software, so the menu's fade can run long.
  const menuGone = async () => {
    const t0 = Date.now();
    while (Date.now() - t0 < 2000 && (await page.evaluate(`!!${sr}.querySelector('[role=menu]')`))) await wait(50);
    return Date.now() - t0;
  };
  log("menu closed after", await menuGone(), "ms");
  const picked = await chipBox();
  const state = await page.evaluate(
    `(() => ({ menu: !!${sr}.querySelector('[role=menu]'), focus: ${sr}.activeElement?.getAttribute('aria-label'), composer: !!${sr}.querySelector('[aria-label=Instruction]') }))()`,
  );
  log("picked:", picked.name, JSON.stringify(state));
  if (picked.name !== "Formal") throw new Error("stylemenu: picking Formal should set it");
  if (state.menu || !state.composer || state.focus !== "Instruction")
    throw new Error("stylemenu: the menu should close, leaving the Composer open and focused");
  await page.keyboard.press("Tab");
  await wait(300);
  log("Tab after the menu:", (await chipBox()).name);
  if ((await chipBox()).name !== "Default") throw new Error("stylemenu: Tab should wrap to Default");
  // Esc in the menu closes only the menu.
  await page.click("pebble-island >> [data-style]");
  for (
    let t = 0;
    t < 2000 && (await page.evaluate(`${sr}.querySelectorAll('[role=menuitemradio]').length`)) !== 3;
    t += 50
  )
    await wait(50);
  await wait(250);
  await page.keyboard.press("Escape");
  await menuGone();
  await wait(100);
  const esc = await page.evaluate(
    `(() => ({ menu: !!${sr}.querySelector('[role=menu]'), composer: !!${sr}.querySelector('[aria-label=Instruction]'), focus: ${sr}.activeElement?.getAttribute('aria-label'), layer: ${sr}.querySelector('.pebble-layer')?.matches(':popover-open') }))()`,
  );
  log("Esc in the menu:", JSON.stringify(esc));
  if (esc.menu || !esc.composer || esc.focus !== "Instruction" || esc.layer)
    throw new Error("stylemenu: Esc in the menu should close just the menu, back to the Composer");
  // Dark, for a look.
  await sw.evaluate(() => chrome.storage.local.set({ theme: "dark" }));
  await wait(300);
  await page.click("pebble-island >> [data-style]");
  for (
    let t = 0;
    t < 2000 && (await page.evaluate(`${sr}.querySelectorAll('[role=menuitemradio]').length`)) !== 3;
    t += 50
  )
    await wait(50);
  await wait(400);
  await shot("62-style-menu-dark");
  await page.keyboard.press("Escape");
  await menuGone();
  await sw.evaluate(() => chrome.storage.local.set({ theme: "light" }));
  await wait(300);
  // The close hint is a button.
  await page.click("pebble-island >> button:has-text('close')");
  let closed = false;
  for (let t = 0; t < 2000 && !closed; t += 100) {
    await wait(100);
    closed = await page.evaluate(`!${sr}.querySelector('[aria-label=Instruction]')`);
  }
  log("close clicked:", closed ? "Composer closed" : "still open");
  if (!closed) throw new Error("stylemenu: clicking close should close the Composer");
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: false }, siteStyles: {} }));
  await page.fill("#ta", "");
}

if (want("popup")) {
  // The popup on the test page: On/Off for the site, and (Pro) its own Style.
  const pageTab = await sw.evaluate(async () =>
    (await chrome.tabs.query({})).find((t) => t.url?.startsWith("http://localhost:8765")),
  );
  await sw.evaluate(() =>
    chrome.storage.local.set({
      disabledSites: [],
      license: { paid: false },
      siteStyles: {},
      styles: [
        { id: "default", name: "Default", prompt: "Fix grammar" },
        { id: "casual", name: "Casual", prompt: "Keep it casual" },
      ],
    }),
  );
  const open = async () => {
    const pop = await ctx.newPage();
    await pop.setViewportSize({ width: 340, height: 600 });
    await pop.addInitScript((t) => {
      const q = chrome.tabs.query;
      chrome.tabs.query = async (o) => (o && o.active ? [t] : q(o));
      // The popup closes itself after opening settings; a test page stays.
      window.close = () => {};
    }, pageTab);
    await pop.goto(`chrome-extension://${extId}/popup.html`);
    await pop.waitForSelector("main");
    await wait(300);
    return pop;
  };
  const stored = (k) => sw.evaluate(async (k) => (await chrome.storage.local.get(k))[k], k);
  const expect = (label, got, want) => {
    log(`popup ${label}:`, JSON.stringify(got));
    if (JSON.stringify(got) !== JSON.stringify(want))
      throw new Error(`popup ${label}: expected ${JSON.stringify(want)}`);
  };

  let pop = await open();
  expect("host", await pop.locator("#site-label").innerText(), "localhost");
  await pop.getByRole("tab", { name: "Off" }).click();
  await wait(200);
  expect("Off writes the site", await stored("disabledSites"), ["localhost"]);
  await pop.getByRole("tab", { name: "On" }).click();
  await wait(200);
  expect("On clears it", await stored("disabledSites"), []);
  // Free: no select, a Pro mark instead.
  expect("free has no Style select", await pop.getByRole("combobox").count(), 0);
  // The Pro row opens the upgrade sheet right in the popup, and Close comes back.
  await pop.getByRole("button", { name: /Pebble Pro/ }).click();
  await wait(200);
  expect("Pro row opens the sheet", await pop.getByRole("button", { name: /Get Pebble Pro/ }).count(), 1);
  await pop.getByRole("button", { name: "Close" }).click();
  await wait(200);
  expect("Close goes back", await pop.locator("#site-label").innerText(), "localhost");
  await pop.close();

  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: true, source: "test" }, rewritesEnabled: true }));
  pop = await open();
  await pop.getByRole("combobox", { name: "Style on localhost" }).click();
  await pop.getByRole("option", { name: "Casual" }).click();
  await wait(200);
  expect("Pro picks a Style", await stored("siteStyles"), { localhost: "casual" });
  await pop.getByRole("combobox", { name: "Style on localhost" }).click();
  await pop.getByRole("option", { name: "Same as elsewhere" }).click();
  await wait(200);
  expect("Same as elsewhere clears it", await stored("siteStyles"), {});
  await pop.close();
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: false } }));
}

if (want("tips")) {
  // The same text left in a field three times brings up the Snippet Tip, once
  // typing has stopped. Past the first day, with nothing shown before.
  const fresh = () =>
    sw.evaluate(() =>
      chrome.storage.local.set({
        tipsEnabled: true,
        snippets: [],
        license: { paid: false },
        tipLog: { shown: {}, declined: {}, counts: { _start: Date.now() - 2 * 86_400_000 } },
      }),
    );
  const tipOnPage = () =>
    page.evaluate(
      () =>
        document.querySelector("pebble-island")?.shadowRoot?.querySelector("[data-tip]")?.getAttribute("data-tip") ??
        null,
    );
  const leaveWith = async (text) => {
    await page.focus("#ta");
    await page.fill("#ta", text);
    await page.evaluate(() => document.activeElement?.blur());
    await page.focus("#ta");
    await page.fill("#ta", "");
    await page.evaluate(() => document.activeElement?.blur());
    await wait(150);
  };
  const expectTip = (label, got, want) => {
    log(`tips ${label}:`, JSON.stringify(got));
    if (JSON.stringify(got) !== JSON.stringify(want))
      throw new Error(`tips ${label}: expected ${JSON.stringify(want)}`);
  };
  const email = "reach.me@example.org";

  await fresh();
  await wait(200);
  await leaveWith(email);
  await leaveWith(email);
  await wait(2200);
  expectTip("twice is not enough", await tipOnPage(), null);
  await leaveWith(email);
  await wait(2200);
  expectTip("third time shows it", await tipOnPage(), "snippet");
  await shot("tips-snippet");
  const sr = page.locator("pebble-island").locator("[data-tip]");
  await sr.getByRole("button", { name: "Not now" }).first().click();
  // The card leaves with a short exit; under a full run that can take a beat longer.
  for (let i = 0; i < 20 && (await tipOnPage()); i++) await wait(100);
  expectTip("Not now hides it", await tipOnPage(), null);
  const after = await sw.evaluate(async () => (await chrome.storage.local.get("tipLog")).tipLog);
  expectTip("Not now is remembered", [!!after.shown.snippet, after.declined.snippet], [true, 1]);
  // Days apart: a fourth time doesn't bring it straight back.
  await leaveWith(email);
  await wait(2200);
  expectTip("cooldown holds it back", await tipOnPage(), null);

  // Taking it up opens Snippets with the text saved.
  await fresh();
  await wait(200);
  for (let i = 0; i < 3; i++) await leaveWith(email);
  await wait(2200);
  expectTip("shows again on a fresh log", await tipOnPage(), "snippet");
  const opened = ctx.waitForEvent("page");
  await sr.getByRole("button", { name: "Save as a Snippet" }).click();
  const opts = await opened;
  await opts.waitForLoadState();
  await wait(900);
  const saved = await sw.evaluate(async () => (await chrome.storage.local.get("snippets")).snippets.map((s) => s.text));
  expectTip("Save as a Snippet saves it", saved, [email]);
  expectTip("and lands on Snippets", new URL(opts.url()).hash, "#/snippets");
  await opts.close();

  // At the free limit, the Tip's Pro action opens the upgrade sheet on the page
  // (no settings tab), and once Pro arrives it carries on to save the text.
  await fresh();
  await sw.evaluate(() =>
    chrome.storage.local.set({
      snippets: ["a", "b", "c"].map((t) => ({ id: t, trigger: `s${t}`, text: `saved ${t}` })),
    }),
  );
  await wait(200);
  for (let i = 0; i < 3; i++) await leaveWith(email);
  await wait(2200);
  expectTip("full: the Tip offers Pro", await tipOnPage(), "snippet");
  const pagesBefore = ctx.pages().length;
  await sr.getByRole("button", { name: "Unlock and save" }).click();
  await wait(500);
  const sheetOnPage = () =>
    page.evaluate(
      () =>
        document
          .querySelector("pebble-island")
          ?.shadowRoot?.querySelector("[data-upgrade]")
          ?.getAttribute("data-upgrade") ?? null,
    );
  expectTip("Unlock opens the sheet on the page", [await sheetOnPage(), ctx.pages().length], ["snippets", pagesBefore]);
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: true, source: "test" } }));
  await wait(300);
  const sheet = page.locator("pebble-island").locator("[data-upgrade]");
  const carried = ctx.waitForEvent("page");
  await sheet.getByRole("button", { name: "Save as a Snippet" }).click();
  const opts2 = await carried;
  await opts2.waitForLoadState();
  await wait(900);
  const saved2 = await sw.evaluate(async () =>
    (await chrome.storage.local.get("snippets")).snippets.map((s) => s.text),
  );
  expectTip("after Pro it saves the text", saved2.includes(email), true);
  // A tab in the background pauses animation; the sheet finishes leaving once it's back.
  await opts2.close();
  await page.bringToFront();
  for (let i = 0; i < 20 && (await sheetOnPage()); i++) await wait(100);
  expectTip("and the sheet is gone", await sheetOnPage(), null);
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: false } }));

  // Turned off: nothing, however often.
  await fresh();
  await sw.evaluate(() => chrome.storage.local.set({ tipsEnabled: false }));
  await wait(200);
  for (let i = 0; i < 3; i++) await leaveWith(email);
  await wait(2200);
  expectTip("off means off", await tipOnPage(), null);
  await sw.evaluate(() =>
    chrome.storage.local.set({ tipsEnabled: true, snippets: [], tipLog: { shown: {}, declined: {}, counts: {} } }),
  );
}

await ctx.close();
server.close();
fs.rmSync(profile, { recursive: true, force: true });
