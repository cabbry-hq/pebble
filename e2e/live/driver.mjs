// One long-lived connection to your own Chrome (remote debugging on :9222),
// so its "allow connection" prompt is answered once for the whole session.
// Test scripts are POSTed to http://127.0.0.1:9339/run and run here with
// `browser`, `context` and helpers from ./helpers.mjs (re-imported per run,
// so helpers can change without reconnecting). Never closes your browser.
//   node e2e/live/driver.mjs
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright-core";

const PORT = 9339;
let browser;
for (const endpoint of ["http://127.0.0.1:9222", "ws://127.0.0.1:9222/devtools/browser"]) {
  try {
    browser = await chromium.connectOverCDP(endpoint, { timeout: 120_000 });
    console.log(`connected via ${endpoint}`);
    break;
  } catch (error) {
    console.log(`could not connect via ${endpoint}: ${error.message.split("\n")[0]}`);
  }
}
if (!browser) process.exit(1);
browser.on("disconnected", () => {
  console.log("browser disconnected");
  process.exit(2);
});

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
http
  .createServer(async (req, res) => {
    if (req.method !== "POST") {
      res.end(JSON.stringify({ ok: true, contexts: browser.contexts().length }));
      return;
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    const logs = [];
    const log = (...a) => logs.push(a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" "));
    try {
      const helpers = await import(`${path.join(import.meta.dirname, "helpers.mjs")}?t=${Date.now()}`);
      const context = browser.contexts()[0];
      const fn = new AsyncFunction("browser", "context", "h", "log", body);
      const result = await fn(browser, context, helpers, log);
      res.end(JSON.stringify({ ok: true, result, logs }, null, 1));
    } catch (error) {
      res.end(JSON.stringify({ ok: false, error: String(error?.stack ?? error).slice(0, 2000), logs }, null, 1));
    }
  })
  .listen(PORT, "127.0.0.1", () => console.log(`driver listening on ${PORT}`));
