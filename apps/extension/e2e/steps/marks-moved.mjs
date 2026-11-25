import { log, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";

// Steps: moved.
//
// A Field can move with no scroll and no change to its size: ChatGPT puts an
// attachment above its box, a banner opens above a form, a sticky composer
// slides or a side panel pushes the page over. Marks follow it, within a
// frame or two, and so does the Island open at one.

const TEXT = "I recieve the letter becuase their is alot of work to do.";

/** A composer like ChatGPT's: a column whose attachments sit above the text box. */
const HTML = `
  <div id="shell" style="padding:24px">
    <div id="composer" style="display:flex;flex-direction:column;gap:8px;width:560px;padding:12px;border:1px solid #ccc;border-radius:24px">
      <div id="attachments"></div>
      <textarea id="prompt" rows="4" style="width:auto;margin:0;border:0;outline:0;resize:none"></textarea>
    </div>
  </div>`;

/** Each Mark's first line, against the text box's corner. */
const offsets = (page) =>
  page.evaluate(() => {
    const f = document.querySelector("#prompt").getBoundingClientRect();
    const sr = document.querySelector("pebble-island")?.shadowRoot;
    return [...(sr?.querySelectorAll(".pebble-marks .content > div") ?? [])].map((el) => {
      const b = el.firstElementChild.getBoundingClientRect();
      return { x: Math.round(b.x - f.x), y: Math.round(b.y - f.y) };
    });
  });

/**
 * Move the Field one of these ways (or put it back), then wait three frames:
 * once the move has landed, the watcher hears it and the Marks follow.
 */
const moveAndWait = (page, how, back = false) =>
  page.evaluate(
    async ([how, back]) => {
      const $ = (s) => document.querySelector(s);
      if (how === "an attachment above it") {
        if (back) $("#thumb").remove();
        else
          $("#attachments").append(
            Object.assign(document.createElement("div"), {
              id: "thumb",
              style: "width:120px;height:110px;border-radius:16px;background:#333",
            }),
          );
      } else if (how === "an ancestor's margin") $("#composer").style.marginTop = back ? "" : "70px";
      else if (how === "an ancestor's transform") $("#shell").style.transform = back ? "" : "translate(40px, 90px)";
      else if (how === "an ancestor sliding (a transition)") {
        const shell = $("#shell");
        const done = new Promise((r) => shell.addEventListener("transitionend", r, { once: true }));
        shell.style.transition = "transform 300ms ease-out";
        shell.style.transform = back ? "" : "translateY(60px)";
        await done;
      }
      for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
    },
    [how, back],
  );

const fieldTop = (page) => page.evaluate(() => Math.round(document.querySelector("#prompt").getBoundingClientRect().y));

/** Each way the Field moves. */
const CASES = [
  "an attachment above it",
  "an ancestor's margin",
  "an ancestor's transform",
  "an ancestor sliding (a transition)",
];

if (want("moved")) {
  const site = await sitePage("https://moved.pebble.test/", HTML);
  const { page } = site;
  await page.click("#prompt");
  await page.evaluate((t) => {
    const el = document.querySelector("#prompt");
    el.value = t;
    el.setSelectionRange(t.length, t.length);
    el.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }, TEXT);
  const shown = await site.settledMarks();
  expect(shown.length >= 3, "moved", `expected Marks to start with (got ${shown.length})`);
  const before = JSON.stringify(await offsets(page));

  const failed = [];
  for (const c of CASES) {
    const top = await fieldTop(page);
    await moveAndWait(page, c);
    const moved = (await fieldTop(page)) - top;
    const after = JSON.stringify(await offsets(page));
    const ok = moved !== 0 && after === before;
    log(`  ${ok ? "ok  " : "FAIL"} moved, ${c}: the Field moved ${moved}px, Marks ${ok ? "followed" : "stayed"}`);
    if (!ok) failed.push(c);
    await moveAndWait(page, c, true);
    if (JSON.stringify(await offsets(page)) !== before) failed.push(`${c}, moved back`);
  }
  await site.shot("moved-marks");

  // The Island open at a Mark follows it too.
  const first = (await site.marks())[0];
  await page.mouse.move(first.x + first.w / 2, first.y + 4);
  const help = await site.until(() => site.island(), 3000);
  const islandY = () =>
    page.evaluate(() => {
      const all = document.querySelector("pebble-island").shadowRoot.querySelectorAll(".island");
      return Math.round(all[all.length - 1].getBoundingClientRect().y);
    });
  if (!help) failed.push("no help opened for the Mark");
  else {
    const y0 = await islandY();
    const top = await fieldTop(page);
    await moveAndWait(page, CASES[0]);
    const moved = (await fieldTop(page)) - top;
    await wait(400); // the shell may spring to its new place
    const dy = (await islandY()) - y0;
    const ok = Math.abs(dy - moved) <= 2;
    log(`  ${ok ? "ok  " : "FAIL"} moved, the Island: the Field moved ${moved}px, the Island ${dy}px`);
    if (!ok) failed.push("the Island didn't follow");
    await site.shot("moved-island");
  }
  await site.close();
  log(`moved: ${failed.length ? `${failed.length} failed` : "Marks and the Island follow the Field"}`);
  expect(!failed.length, "moved", failed.join("; "));
}
