import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { CHROMIUM, EXT, log, wait, want } from "../harness.mjs";
import { expect } from "../site.mjs";

// Steps: orphaned.

// The extension reloads (an update) under an open tab: the content script
// there is orphaned, and must tear down. The Island and its Marks go, the
// Field gets its spellcheck back and the site's own checker shows again (the
// "quiet" stylesheet goes), and Alt and typing are the page's. In a browser of
// its own, since reloading the extension would cut the other steps off from it.
if (want("orphaned")) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pebble-e2e-orphan-"));
  const browser = await chromium.launchPersistentContext(dir, {
    executablePath: CHROMIUM,
    headless: !process.env.HEADED,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    viewport: { width: 900, height: 760 },
  });
  const sw = browser.serviceWorkers()[0] ?? (await browser.waitForEvent("serviceworker"));
  // Gmail's rule hides Gmail's own underline while Pebble Marks the box (see the quiet step).
  const url = "https://mail.google.com/mail/u/0/";
  await browser.route(`${new URL(url).origin}/**`, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><html><head><meta charset="utf-8">
        <style>.ng.G8OMXb { border-bottom: 2px dotted rgb(219, 55, 45); } #ed { min-height: 80px; width: 520px; }</style></head>
        <body><div id="ed" contenteditable="true">I <span id="w" class="ng G8OMXb">recieve</span> it</div>
        <script>
          window.__keys = [];
          window.addEventListener("keydown", (e) => window.__keys.push(e.key + (e.defaultPrevented ? ":taken" : "")));
        </script></body></html>`,
    }),
  );
  const page = await browser.newPage();
  await page.goto(url);
  const look = () =>
    page.evaluate(() => {
      const sr = document.querySelector("pebble-island")?.shadowRoot;
      const ed = document.getElementById("ed");
      return {
        host: !!document.querySelector("pebble-island"),
        marks: sr?.querySelectorAll(".pebble-marks .content > div").length ?? 0,
        spellcheck: ed.getAttribute("spellcheck"),
        siteUnderline: getComputedStyle(document.getElementById("w")).borderBottomStyle !== "none",
        text: ed.innerText,
      };
    });
  const until = async (ok, ms) => {
    for (let t = 0; t < ms; t += 100) {
      const now = await look();
      if (ok(now)) return now;
      await wait(100);
    }
    return look();
  };

  await page.click("#ed");
  await page.keyboard.press("End");
  await page.keyboard.type(" teh", { delay: 20 });
  const marking = await until((n) => n.marks > 0 && n.spellcheck === "false" && !n.siteUnderline, 5000);
  log("orphaned: before the reload:", JSON.stringify(marking));
  expect(marking.marks > 0 && marking.spellcheck === "false", "orphaned", "Pebble should be Marking the box first");

  await sw.evaluate(() => chrome.runtime.reload());
  const after = await until((n) => !n.host && n.spellcheck === null && n.siteUnderline, 4000);
  log("orphaned: after the reload:", JSON.stringify(after));
  expect(!after.host, "orphaned", "the old Island and its Marks should be removed");
  expect(after.spellcheck === null, "orphaned", "the box should get its own spellcheck back");
  expect(after.siteUnderline, "orphaned", "the site's own underline should show again");

  // Alt and typing are the page's now.
  await page.evaluate(() => (window.__keys = []));
  await page.keyboard.down("Alt");
  await wait(60);
  await page.keyboard.up("Alt");
  await page.keyboard.type(" ok", { delay: 20 });
  await wait(300);
  const heard = await page.evaluate(() => window.__keys);
  const end = await look();
  log("orphaned: the page heard", JSON.stringify(heard), "text:", JSON.stringify(end.text));
  expect(heard[0] === "Alt", "orphaned", "Alt should reach the page");
  expect(end.text.endsWith("teh ok") && !end.host, "orphaned", "typing should land in the box, with no Island");

  await browser.close();
  fs.rmSync(dir, { recursive: true, force: true });
}
