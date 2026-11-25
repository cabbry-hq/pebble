import { log, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";
import { stubModel, unstubModel } from "../stub.mjs";

// Steps: alt-first.
//
// The note above to-do 1 in docs/grammarly-site-quirks.md: Outlook opens its
// ribbon's key tips on a lone Alt, so a lone Charge key held in a Field must
// not reach the page's listeners, not even a window capture listener the page
// added as early as it can. Alt+letter, Alt outside a Field, fake keys and a
// site that keeps its keys (Sheets) still reach the page.

/** The page's own listener, added by its first script: what it heard, in order. */
const EAR = `<script>
  window.heard = [];
  for (const type of ["keydown", "keyup"])
    window.addEventListener(type, (e) => heard.push(type.slice(3) + ":" + e.key + (e.repeat ? "*" : "")), true);
</script>`;
const heard = (site) => site.page.evaluate(() => window.heard.splice(0));
const composerOpen = (site) =>
  site.page.evaluate(() => !!document.querySelector("pebble-island")?.shadowRoot?.querySelector("textarea"));

if (want("alt-first")) {
  const site = await sitePage(
    "https://keys.pebble.test/",
    `${EAR}<textarea id="box"></textarea><button id="away">Away</button>`,
    "alt-first",
  );
  await site.page.click("#box");
  await site.page.keyboard.type("I recieve teh letter", { delay: 10 });
  await wait(800); // the Island mounts on first focus
  await site.page.keyboard.press("Escape");
  await wait(150);
  await heard(site);

  // A lone hold Charges, and the page hears nothing of it: down, repeats or up.
  await stubModel(["I received the letter."]);
  await site.page.keyboard.down("Alt");
  const charging = await site.until(() => site.island(), 600);
  for (let i = 0; i < 3; i++) await site.page.keyboard.down("Alt"); // what holding a key repeats
  await wait(900);
  await site.page.keyboard.up("Alt");
  const listed = await site.until(async () => (await site.island())?.includes("to refine"), 12000);
  const hold = await heard(site);
  log("alt-first hold:", JSON.stringify(charging), "| page heard:", JSON.stringify(hold));
  expect(!!charging, "alt-first hold", "the Charge should show while Alt is held");
  expect(!!listed, "alt-first hold", `the Rewrites should show (${await site.island()})`);
  expect(hold.length === 0, "alt-first hold", `the page heard ${hold}`);

  // A tap over the Rewrites opens the Composer, and the page hears nothing of it either.
  await site.page.keyboard.down("Alt");
  await wait(40);
  await site.page.keyboard.up("Alt");
  const composer = await site.until(() => composerOpen(site), 2000);
  const tap = await heard(site);
  log("alt-first tap:", composer, "| page heard:", JSON.stringify(tap));
  expect(!!composer, "alt-first tap", "a tap over the Rewrites should open the Composer");
  expect(tap.length === 0, "alt-first tap", `the page heard ${tap}`);
  // Out of the Composer and the Rewrites, back in the box.
  for (let i = 0; i < 2; i++) {
    await site.page.keyboard.press("Escape");
    await wait(200);
  }
  await site.page.focus("#box");
  await wait(200);
  await heard(site);
  await unstubModel();

  // Alt+letter: the Charge never starts, and the page hears the letter and Alt's up (only the lone down is kept).
  await site.page.keyboard.down("Alt");
  await site.page.keyboard.press("k");
  await site.page.keyboard.up("Alt");
  await wait(300);
  const combo = await heard(site);
  const after = await site.island();
  log("alt-first combo:", JSON.stringify(combo), "| island:", JSON.stringify(after));
  expect(
    combo.join(" ") === "down:k up:k up:Alt",
    "alt-first combo",
    `the page should hear k down and up, then Alt up (heard ${combo})`,
  );
  expect(!after?.includes("to refine"), "alt-first combo", "Alt+letter must not Charge");

  // A fake Alt (the page's own) and Alt outside a Field reach the page.
  await site.page.evaluate(() => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Alt", bubbles: true }));
    window.dispatchEvent(new KeyboardEvent("keyup", { key: "Alt", bubbles: true }));
  });
  await site.page.focus("#away");
  await site.page.keyboard.down("Alt");
  await wait(200);
  await site.page.keyboard.up("Alt");
  const outside = await heard(site);
  log("alt-first fake, then outside a Field:", JSON.stringify(outside));
  expect(
    outside.join(" ") === "down:Alt up:Alt down:Alt up:Alt",
    "alt-first outside",
    `the page should hear both (heard ${outside})`,
  );
  await site.close();

  // A site that keeps its keys (Sheets) hears the Charge key as before.
  const sheets = await sitePage(
    "https://docs.google.com/spreadsheets/d/stand-in/edit",
    `${EAR}<div id="cell" contenteditable="true">I recieve teh letter</div>`,
    "alt-first sheets",
  );
  await sheets.page.click("#cell");
  await sheets.page.keyboard.press("End");
  await wait(800);
  await heard(sheets);
  await sheets.page.keyboard.down("Alt");
  await wait(200);
  await sheets.page.keyboard.press("Escape"); // ends the Charge before it asks for anything
  await sheets.page.keyboard.up("Alt");
  const kept = await heard(sheets);
  log("alt-first sheets:", JSON.stringify(kept));
  expect(kept[0] === "down:Alt", "alt-first sheets", `Sheets should hear Alt (heard ${kept})`);
  await sheets.close();
}
