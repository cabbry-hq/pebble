import fs from "node:fs";
import path from "node:path";
import { ctx, log, SHOTS, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";

// Steps: covered.
//
// The page's own UI over a Field's text (Google Docs' comment and emoji pill,
// a menu, a popup) hides the Marks under it, as the page's own underlines
// would be: Pebble's layer is in the top layer, above all of it, and used to
// paint over it. The Marks come back when it goes.

/** The viewport box of each Mark's first line. */
const markBoxes = (page) =>
  page.evaluate(() =>
    [
      ...(document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".pebble-marks .content > div") ?? []),
    ].map((el) => {
      const b = el.firstElementChild.getBoundingClientRect();
      return { x: b.x, y: b.y, w: b.width, h: b.height };
    }),
  );

/**
 * Whether Pebble paints anything in `box`: its screenshot with Pebble's layer
 * shown and hidden differs. (The page's hit test can't tell: Pebble's layer
 * lets the pointer through.)
 */
const painted = async (page, box) => {
  const clip = { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.w), height: Math.ceil(box.h) };
  const layer = (v) =>
    page.evaluate((v) => {
      document.querySelector("pebble-island").shadowRoot.querySelector(".pebble-marks").style.visibility = v;
    }, v);
  const shown = await page.screenshot({ clip });
  await layer("hidden");
  const hidden = await page.screenshot({ clip });
  await layer("");
  return !shown.equals(hidden);
};

/** Where a pill goes over the Mark `m` and its underline, in the viewport. */
const over = (m) => ({ x: m.x - 10, y: m.y - 8, w: m.w + 20, h: m.h + 16 });

/**
 * Put a pill like Docs' (a white rounded box with two buttons) at `box` in the
 * viewport, as the last child of `parent` (a selector), with `className`.
 */
const addPill = (page, box, parent = "body", className = "") =>
  page.evaluate(
    ([box, parent, className]) => {
      const holder = document.querySelector(parent);
      const r = holder === document.body ? { left: 0, top: 0 } : holder.getBoundingClientRect();
      const el = document.createElement("div");
      el.className = className;
      el.style.cssText = `position:absolute; z-index:502; box-sizing:border-box; display:flex; gap:4px; padding:6px;
        background:#fff; border-radius:20px; box-shadow:0 1px 4px rgb(0 0 0 / 0.3);
        left:${box.x - r.left + holder.scrollLeft}px; top:${box.y - r.top + holder.scrollTop}px;
        width:${box.w}px; height:${box.h}px;`;
      el.innerHTML =
        '<button style="all:unset;width:24px;height:24px">+</button><button style="all:unset;width:24px;height:24px">:)</button>';
      holder.append(el);
    },
    [box, parent, className],
  );

/** Wait for `ok()` to hold, up to `ms`. */
const until = async (ok, ms = 3000) => {
  for (let t = 0; t < ms; t += 100) {
    if (await ok()) return true;
    await wait(100);
  }
  return false;
};

if (want("covered")) {
  // Any site: a box the page floats over the text after the Marks showed.
  const site = await sitePage(
    "https://covers.pebble.test/",
    `<div id="ed" contenteditable="true">I recieve the letter and then teh parcel becuase of you.</div>`,
  );
  await site.page.click("#ed");
  await site.page.keyboard.press("Control+End");
  expect((await site.settledMarks()).length === 3, "covered", "expected 3 Marks");
  const [first, , last] = await markBoxes(site.page);
  const pill = over(first);
  await addPill(site.page, pill, "body", "pill");
  const hidden = await until(async () => !(await painted(site.page, pill)));
  const others = await painted(site.page, last);
  log("covered: under the pill", hidden ? "nothing" : "a Mark", "| a Mark elsewhere", others ? "shows" : "is gone");
  await site.shot("covered-pill");
  expect(hidden, "covered", "the Mark under the page's pill should not paint over it");
  expect(others, "covered", "a Mark the pill doesn't cover should still show");

  // The pointer on the pill is on the pill: no help opens for the Mark under it.
  await site.page.mouse.move(pill.x + pill.w / 2, pill.y + pill.h / 2);
  await wait(600);
  const help = await site.island();
  log("covered: pointer on the pill:", help ?? "(no help)");
  expect(!help, "covered", "the pointer on the pill should not open the Mark under it");
  await site.page.mouse.move(5, 5);

  // The pill goes: the Mark is back.
  await site.page.evaluate(() => document.querySelector(".pill").remove());
  const back = await until(() => painted(site.page, first));
  log("covered: pill gone, the Mark", back ? "is back" : "stays hidden");
  expect(back, "covered", "the Mark should show again once the pill goes");
  await site.close();

  // Google Docs (the stand-in): its pill sits inside the editor, the Field's own box.
  const html = fs.readFileSync(path.join(import.meta.dirname, "../docs-stand-in.html"));
  await ctx.route("https://docs.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: html }));
  const page = await ctx.newPage();
  await page.goto("https://docs.google.com/document/d/pebble-e2e-covers/edit");
  await until(() => page.evaluate(() => !!document.querySelector("pebble-island")), 8000);
  const sheet = await page.locator(".kix-page-paginated").boundingBox();
  await page.mouse.click(sheet.x + 60, sheet.y + 50);
  await page.evaluate(() => window.standIn.load("I recieve the letter becuase their is alot of work."));
  expect(await until(async () => (await markBoxes(page)).length === 4, 8000), "covered docs: expected 4 Marks");
  await wait(400);
  const marks = await markBoxes(page);
  const shownBefore = await Promise.all(marks.map((m) => painted(page, m)));
  const docsPill = over(marks[0]);
  await addPill(page, docsPill, ".kix-appview-editor", "docs-bubble");
  const docsHidden = await until(async () => !(await painted(page, docsPill)));
  const docsOthers = await Promise.all(marks.slice(1).map((m) => painted(page, m)));
  log(
    "covered docs: before the pill",
    shownBefore.map((s) => (s ? "shows" : "gone")).join(" "),
    "| under the pill",
    docsHidden ? "nothing" : "a Mark",
    "| the others",
    docsOthers.map((s) => (s ? "show" : "gone")).join(" "),
  );
  await page.screenshot({ path: path.join(SHOTS, "covered-docs.png") });
  expect(shownBefore.every(Boolean), "covered docs", "every Mark should show on Docs' pages before the pill");
  expect(docsHidden, "covered docs", "the Mark under Docs' pill should not paint over it");
  expect(docsOthers.every(Boolean), "covered docs", "the Marks the pill doesn't cover should still show");
  await page.evaluate(() => document.querySelector(".docs-bubble").remove());
  expect(await until(() => painted(page, marks[0])), "covered docs", "the Mark should show again once the pill goes");
  log("covered docs: pill gone, the Mark is back");
  await page.close();
  await ctx.unroute("https://docs.google.com/**");
}
