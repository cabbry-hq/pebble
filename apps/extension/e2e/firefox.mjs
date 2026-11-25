import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

// A check of the Firefox build in a real Firefox, through geckodriver (Playwright's
// Firefox can't load an add-on):
//   pnpm build:firefox && pnpm e2e:firefox
// It covers what differs from Chrome: the add-on installs, the background answers,
// Candidates show and a pick writes, Marks draw, a Charge fires, and Pebble's own
// pages open. Screenshots land in .output/e2e-firefox/. HEADED=1 shows the window.
// NET=1 adds the two checks that reach OpenAI: a sign-in that outlasts the
// background's rest (about a minute), and a Rewrite with the account in ~/.codex.

const ROOT = path.resolve(import.meta.dirname, "..");
const EXT = path.join(ROOT, ".output/firefox-mv3");
// Under the project, not the system's temp folder: a Firefox installed as a snap can't read that.
const SHOTS = path.join(ROOT, ".output/e2e-firefox");
fs.mkdirSync(SHOTS, { recursive: true });
const DRIVER = `http://127.0.0.1:${process.env.GECKO_PORT ?? 4447}`;
const BENCH = `http://localhost:${process.env.E2E_PORT ?? 8766}/`;
const bench = fs.readFileSync(path.join(import.meta.dirname, "bench.html"));
const server = http.createServer((_, res) => res.end(bench)).listen(new URL(BENCH).port);
const log = (...a) => console.log(...a);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// With system access, WebDriver may read the add-on's own pages too.
const driver = spawn("geckodriver", ["--port", new URL(DRIVER).port, "--allow-system-access"], { stdio: "ignore" });
let session = "";
/** One WebDriver command; its `value`, or an error with what Firefox said. */
async function wd(method, command, body) {
  const res = await fetch(`${DRIVER}/session${session && `/${session}`}${command}`, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const { value } = await res.json();
  if (!res.ok) throw new Error(`${method} ${command}: ${value?.message ?? res.status}`);
  return value;
}
const run = (script, ...args) => wd("POST", "/execute/sync", { script, args });
const goto = (url) => wd("POST", "/url", { url });
const shot = async (name) =>
  fs.writeFileSync(path.join(SHOTS, `${name}.png`), Buffer.from(await wd("GET", "/screenshot"), "base64"));
const click = async (css) => {
  const el = await wd("POST", "/element", { using: "css selector", value: css });
  await wd("POST", `/element/${Object.values(el)[0]}/click`, {});
};
const keys = (actions) => wd("POST", "/actions", { actions: [{ type: "key", id: "keys", actions }] });
/** Keys as a person presses them: text, or one of the named keys below. */
const type = (text, pause = 30) =>
  keys(
    [...text].flatMap((value) => [
      { type: "keyDown", value },
      { type: "keyUp", value },
      { type: "pause", duration: pause },
    ]),
  );
const TAB = "\uE004";
const ESCAPE = "\uE00C";
const ALT = "\uE00A";
/** Hold the Charge key for `ms`, then let go. What the Island said while it was held. */
const charge = async (ms) => {
  await keys([
    { type: "keyDown", value: ALT },
    { type: "pause", duration: ms },
  ]);
  const held = await island();
  await keys([{ type: "keyUp", value: ALT }]);
  return held;
};
/** Poll `read` until `ok` likes what it returns. */
async function until(label, read, ok, ms = 8000) {
  let got;
  for (let t = 0; t < ms; t += 150) {
    got = await read();
    if (ok(got)) return got;
    await wait(150);
  }
  throw new Error(`${label}: got ${JSON.stringify(got)}`);
}
const island = () =>
  run(`const el = document.querySelector("pebble-island")?.shadowRoot?.querySelector(".island");
    if (!el || Number(getComputedStyle(el).opacity) === 0) return null;
    const live = [...(el.firstElementChild?.children ?? [])].filter((slot) => !slot.hasAttribute("data-leaving"));
    return live.map((slot) => slot.innerText).join(" ").replace(/\\s+/g, " ").trim();`);
const marks = () =>
  run(`const sr = document.querySelector("pebble-island")?.shadowRoot;
    return [...(sr?.querySelectorAll(".pebble-marks .content > div") ?? [])].map((el) => el.className.split(" ")[0]);`);

/** The two checks that reach OpenAI. */
async function net(home) {
  // A sign-in that takes a while: Firefox rests a quiet background after 30 s, and the
  // redirect must still be caught (a made-up one here, which Pebble turns down).
  await goto(`${home}/options.html#/ai`);
  const me = await wd("GET", "/window");
  const before = await wd("GET", "/window/handles");
  const signIn = { using: "xpath", value: "//button[contains(., 'Sign in with ChatGPT')]" };
  const button = await until("sign-in button", () => wd("POST", "/element", signIn).catch(() => null), Boolean);
  await wd("POST", `/element/${Object.values(button)[0]}/click`, {});
  const after = await until(
    "sign-in tab",
    () => wd("GET", "/window/handles"),
    (all) => all.length > before.length,
    15000,
  );
  const tab = after.find((handle) => !before.includes(handle));
  await wd("POST", "/window", { handle: tab });
  log("sign-in: waiting past the background's rest…");
  await wait(50_000);
  // The tab closes under the command, which then fails: that's the catch working.
  await goto("http://localhost:1455/auth/callback?code=none&state=not-the-state").catch(() => {});
  await until(
    "sign-in tab closed",
    () => wd("GET", "/window/handles"),
    (all) => !all.includes(tab),
  );
  await wd("POST", "/window", { handle: me });
  await until(
    "the refusal",
    () => run(`return document.body.innerText`),
    (text) => /did not match/.test(text),
  );
  log("sign-in: redirect caught");

  // A Rewrite: the background streams from the model, and "1" writes it into the Field.
  const auth = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".codex/auth.json"), "utf8")).tokens;
  await run(
    `const t = arguments[0];
    return browser.storage.local.set({ provider: "chatgpt", chatgptCredentials: {
      accessToken: t.access_token, refreshToken: t.refresh_token, idToken: t.id_token, accountId: t.account_id } });`,
    auth,
  );
  await goto(BENCH);
  await click("#ta");
  await type("i relly want to go their tommorow", 5);
  await type(ESCAPE);
  await charge(1100);
  await until("rewrites", island, (text) => !!text && /refine/.test(text), 40000);
  await shot("rewrites");
  await type("1");
  const written = await until(
    "rewrite applied",
    () => run(`return document.querySelector("#ta").value`),
    (v) => /tomorrow/.test(v),
  );
  log("rewrite:", written);
}

try {
  await until(
    "geckodriver",
    () =>
      fetch(`${DRIVER}/status`).then(
        (r) => r.ok,
        () => false,
      ),
    Boolean,
  );
  const started = await wd("POST", "", {
    capabilities: {
      alwaysMatch: {
        browserName: "firefox",
        "moz:firefoxOptions": { args: process.env.HEADED ? [] : ["-headless"] },
      },
    },
  });
  session = started.sessionId;
  log("firefox", started.capabilities.browserVersion);
  await wd("POST", "/window/rect", { width: 900, height: 760 });

  // Installing opens the setup page, as a store install does; its address has the add-on's own host.
  await wd("POST", "/moz/addon/install", { path: EXT, temporary: true });
  const tabs = await until(
    "setup tab",
    () => wd("GET", "/window/handles"),
    (all) => all.length > 1,
  );
  await wd("POST", "/window", { handle: tabs.at(-1) });
  const setup = await until(
    "setup page",
    () => wd("GET", "/url"),
    (url) => url.startsWith("moz-extension://"),
  );
  const home = setup.slice(0, setup.indexOf("/", "moz-extension://".length));
  log("setup:", setup.replace(home, ""));
  await wait(1500);
  await shot("setup");

  // Candidates and a pick: the content script, the background's word engine and the write-back.
  await goto(BENCH);
  await click("#ta");
  await type("I will recieve");
  log("candidates:", await until("candidates", island, (text) => !!text && /receive/.test(text)));
  await shot("candidates");
  await type(TAB);
  await type("1");
  log(
    "picked:",
    await until(
      "pick",
      () => run(`return document.querySelector("#ta").value`),
      (v) => v === "I will receive",
    ),
  );

  // Marks: the spelling ones, and grammar's from Harper (WebAssembly in the background page).
  await run(`const ta = document.querySelector("#ta");
    ta.value = "I recieve the letter becuase their is alot of work. He go to school.";
    ta.dispatchEvent(new InputEvent("input", { bubbles: true }));
    ta.setSelectionRange(0, 0);`);
  const drawn = await until("marks", marks, (m) => m.includes("spelling") && m.includes("grammar"), 20000);
  log("marks:", drawn.join(" "));
  // Past their entrance, so the picture has them.
  await wait(600);
  await shot("marks");

  // A Charge: the held key reaches Pebble, and with no account yet it offers the sign-in.
  await click("#ta");
  await type(ESCAPE);
  log("charge:", await charge(1100));
  log("fired:", await until("sign-in offer", island, (text) => !!text && /Sign in/.test(text)));
  // Once the Island has settled into its new shape.
  await wait(800);
  await shot("charge");
  await type(ESCAPE);

  // Pebble's own pages open: look at their pictures.
  for (const page of ["options.html", "popup.html"]) {
    await goto(`${home}/${page}`);
    await wait(1500);
    log(`${page}:`, await wd("GET", "/url"));
    await shot(page.replace(".html", ""));
  }
  if (process.env.NET) await net(home);
  log("ok");
} finally {
  if (session) await wd("DELETE", "").catch(() => {});
  driver.kill();
  server.close();
}
