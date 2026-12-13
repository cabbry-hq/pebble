// Pre-release sweep in your own Chrome: on each site, a typo must bring up an
// Island the page draws, and an Alt tap a Composer that is drawn and has focus.
// That's what a page can break without any error (Reddit's comment box hid the
// whole Island). Run it before each store release and after changing how the
// Island is placed (session/host.ts, seen.ts, page-events.ts, lib/top-layer.ts).
//
//   node e2e/live/sweep.mjs [site name…]
//
// It drives Chrome through `cdp` (~/agent-dotfiles/bin/cdp), whose one
// long-lived DevTools connection means Chrome asks to allow it once per
// session. Load the release build (.output/chrome-mv3) first. One tab in your
// window, navigated site to site and closed at the end. An Alt tap opens the Composer without a request;
// nothing is posted, and what was typed is cleared before moving on.

import { execFileSync } from "node:child_process";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { SWEEP_SITES } from "./sweep-sites.js";

const SOCK = path.join(process.env.XDG_RUNTIME_DIR || os.tmpdir(), `cdp-${process.getuid()}.sock`);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** One command through the cdp daemon (started by `cdp status` if it isn't running). */
function cdp(method, params = {}, target) {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath: SOCK, path: "/", method: "POST" }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => {
        const r = JSON.parse(body);
        if (r.ok) resolve(r.out);
        else reject(new Error(`${method}: ${r.error}`));
      });
    });
    req.setTimeout(30_000, () => req.destroy(new Error(`${method}: timed out`)));
    req.on("error", reject);
    req.end(JSON.stringify({ method, params, target }));
  });
}

const run = async (tab, expression) => {
  const r = await cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, tab);
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
};
const key = (tab, type, k) => cdp("Input.dispatchKeyEvent", { type, ...k }, tab);
const press = async (tab, k) => {
  await key(tab, "rawKeyDown", k);
  await key(tab, "keyUp", k);
};
const typeText = async (tab, text) => {
  for (const ch of text) {
    await key(tab, "keyDown", { key: ch, text: ch, unmodifiedText: ch });
    await key(tab, "keyUp", { key: ch });
    await wait(35);
  }
};
const click = async (tab, { x, y }) => {
  for (const type of ["mousePressed", "mouseReleased"])
    await cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }, tab);
};
const ALT = { key: "Alt", code: "AltLeft", windowsVirtualKeyCode: 18, nativeVirtualKeyCode: 18 };

/** Every Pebble host on the page (in open shadow roots too), and what its Island shows. */
const ISLAND = `(() => {
  const hosts = [];
  const walk = (root) => { for (const el of root.querySelectorAll("*")) { if (el.tagName === "PEBBLE-ISLAND") hosts.push(el); if (el.shadowRoot) walk(el.shadowRoot); } };
  walk(document);
  for (const host of hosts) {
    const isle = host.shadowRoot?.querySelector(".island");
    if (!isle) continue;
    const r = isle.getBoundingClientRect();
    return {
      text: isle.innerText.replace(/\\s+/g, " ").trim().slice(0, 60),
      drawn: host.checkVisibility() && isle.matches(":popover-open") && r.width > 0 && r.height > 0,
      composer: host.shadowRoot.activeElement?.getAttribute("aria-label") === "Instruction",
    };
  }
  return { text: "", drawn: false, composer: false, hosts: hosts.length };
})()`;

/** Wait for `ok(island)`, up to `ms`; the last Island seen either way. */
async function until(tab, ok, ms) {
  let last;
  for (let t = 0; t < ms; t += 150) {
    last = await run(tab, ISLAND);
    if (ok(last)) return last;
    await wait(150);
  }
  return last;
}

async function check(tab, site) {
  await cdp("Page.navigate", { url: site.url }, tab);
  await wait(site.settle ?? 5000);
  if (site.open) {
    const at = await run(
      tab,
      `(() => {
      const el = document.querySelector(${JSON.stringify(site.open)});
      if (!el) return null;
      el.scrollIntoView({ block: "center" });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`,
    );
    if (at) await click(tab, at);
    await wait(1500);
  }
  const box = await run(
    tab,
    `(() => {
      // The first box a click would really reach (not one in a hidden carousel slide or under a cover).
      for (const el of document.querySelectorAll(${JSON.stringify(site.sel)})) {
        if (el.getBoundingClientRect().height <= 10) continue;
        el.scrollIntoView({ block: "center" });
        const r = el.getBoundingClientRect();
        const x = r.left + Math.min(r.width / 2, 200);
        // Toward its middle, but within the viewport's top half: clear of sticky headers.
        const y = Math.max(r.top + 10, Math.min(r.top + r.height / 2, innerHeight / 2));
        if (!el.contains(document.elementFromPoint(x, y))) continue;
        return { x, y, empty: !(el.value ?? el.innerText ?? "").trim() };
      }
      return null;
    })()`,
  );
  if (!box) return { error: "box not found" };
  if (!box.empty && !site.demo) return { skipped: "the box holds your draft: left alone" };
  await click(tab, box);
  await wait(1200);
  const out = {};
  try {
    // A demo's sample text stays: type after it.
    if (!box.empty)
      await press(tab, {
        key: "End",
        code: "End",
        windowsVirtualKeyCode: 35,
        modifiers: 2,
        commands: ["moveToEndOfDocument"],
      });
    await typeText(tab, box.empty ? "We recieve" : " We recieve");
    const pill = await until(tab, (i) => i.drawn && i.text.includes("receive"), 4000);
    out.pill = pill.drawn && pill.text.includes("receive");
    if (!out.pill) out.sawPill = pill;
    await typeText(tab, " the letter.");
    await wait(400);
    await key(tab, "rawKeyDown", { ...ALT, modifiers: 1 });
    await wait(60);
    await key(tab, "keyUp", ALT);
    const alt = await until(tab, (i) => i.drawn && i.composer, 2500);
    out.composer = alt.drawn && alt.composer;
    if (!out.composer) out.saw = alt;
    await press(tab, { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await wait(400);
  } finally {
    // Clear what was typed, whatever happened.
    await press(tab, { key: "a", code: "KeyA", windowsVirtualKeyCode: 65, modifiers: 2, commands: ["selectAll"] });
    await press(tab, { key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
    await wait(300);
  }
  return out;
}

execFileSync("cdp", ["status"], { stdio: "ignore" });
const only = process.argv.slice(2);
const sites = SWEEP_SITES.filter(
  (s) => !only.length || only.some((o) => s.name.toLowerCase().includes(o.toLowerCase())),
);
// A tab in your window, in front (a background tab gets no frames, and the Island waits for one).
const { targetId: tab } = await cdp("Target.createTarget", { url: "about:blank" });
const results = [];
try {
  for (const site of sites) {
    let r;
    try {
      r = await check(tab, site);
    } catch (e) {
      r = { error: String(e.message).split("\n")[0].slice(0, 120) };
    }
    if (r.skipped) {
      console.log(`skip ${site.name}: ${r.skipped}`);
      continue;
    }
    const ok = !r.error && r.pill && r.composer;
    results.push({ site: site.name, ok, ...r });
    console.log(`${ok ? "ok  " : "FAIL"} ${site.name}`, ok ? "" : JSON.stringify(r));
  }
} finally {
  await cdp("Target.closeTarget", { targetId: tab });
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} sites passed`);
process.exit(failed.length ? 1 : 0);
