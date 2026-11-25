import fs from "node:fs";
import path from "node:path";
import { log, sw, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";
import { chargeAndPick, stubModel, unstubModel } from "../stub.mjs";

// Steps: ime, edge-spaces, mentions.
//
// How Pebble writes into a Field when the page or the writer is mid-way
// through something (to-dos in docs/grammarly-site-quirks.md).

if (want("ime")) {
  // To-do 9: a Candidate picked (with the mouse) while an IME composition is
  // open waits for it to end, then lands where the typo was.
  const site = await sitePage(
    "https://ime.pebble.test/",
    `<textarea id="ta"></textarea><div id="ce" contenteditable="true"></div>`,
  );
  const value = (id) =>
    site.page.evaluate((id) => document.getElementById(id).value ?? document.getElementById(id).innerText, id);
  for (const id of ["ta", "ce"]) {
    await site.page.click(`#${id}`);
    await site.page.keyboard.type("go becuase", { delay: 20 });
    const offered = await site.until(async () => (await site.island())?.includes("because"), 4000);
    expect(offered, `ime ${id}`, "no Candidates");
    await site.page.evaluate((id) => {
      document.getElementById(id).dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true, data: "" }));
    }, id);
    await site.page
      .locator("pebble-island [role=option]")
      .filter({ hasText: /^\s*1?\s*because/ })
      .first()
      .click();
    await wait(400);
    const during = await value(id);
    await site.page.evaluate((id) => {
      document.getElementById(id).dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "" }));
    }, id);
    await wait(500);
    const after = await value(id);
    log(`ime ${id}: during ${JSON.stringify(during)}, after ${JSON.stringify(after)}`);
    expect(during.trim() === "go becuase", `ime ${id}`, "the pick must wait while the composition is open");
    expect(after.trim() === "go because", `ime ${id}`, "the pick should land once the composition ends");
    await site.page.keyboard.press("Control+A");
    await site.page.keyboard.press("Delete");
  }
  await site.close();
}

if (want("edge-spaces")) {
  // To-do 13: CKEditor 5 ignores execCommand and trims the spaces at both ends of a paste,
  // so a write there is a paste that takes in the text beside a space at either end.
  const standIn = fs.readFileSync(path.join(import.meta.dirname, "../fixtures/ck5-stand-in.html"), "utf8");
  const site = await sitePage("https://ck.pebble.test/", standIn, "ck5");
  const text = () => site.page.evaluate(() => document.getElementById("ck").textContent);
  await site.page.click("#ck");

  // A Correction, through the paste fallback.
  await site.page.keyboard.type("We go becuase", { delay: 20 });
  // The editor writes its own DOM and sends no input event: the Mark opens with the caret in it.
  await site.until(async () => (await site.marks()).length, 4000);
  await site.page.keyboard.press("ArrowLeft");
  await site.page.keyboard.press("ArrowLeft");
  await site.until(async () => (await site.island())?.includes("because"), 4000);
  await site.page
    .locator("pebble-island [role=option]")
    .filter({ hasText: /because/ })
    .first()
    .click();
  const fixed = await site.until(async () => (await text()) === "We go because", 2000);
  log("edge-spaces correction:", JSON.stringify(await text()));
  expect(fixed, "edge-spaces correction", "the pick should land by paste");

  // A Rewrite written at the caret starts with the space that parts it from the word before.
  await site.page.keyboard.press("End");
  await stubModel(["Fresh words."]);
  await sw.evaluate(() => chrome.storage.local.set({ writingMode: "insert" }));
  await chargeAndPick(site, "edge-spaces insert");
  const inserted = await site.until(async () => (await text()) === "We go because Fresh words.", 3000);
  log("edge-spaces insert:", JSON.stringify(await text()));
  expect(inserted, "edge-spaces insert", "the space before the inserted text should stay");
  await unstubModel();
  await site.close();
}

if (want("mentions")) {
  // To-do 6: a mention made of editable text (Lexical's, on Facebook) gets no Mark, and a
  // Rewrite of the whole box writes the words around it, so the chip itself stays. Slack's
  // chip isn't editable at all.
  const site = await sitePage(
    "https://mentions.pebble.test/",
    `<div id="lx" contenteditable="true"><p>I seen <span id="lm" data-lexical-text="true" spellcheck="false" style="color:#1877f2">Zorblax Quentino</span> yesterday, he were happy.</p></div>
    <div id="sk" contenteditable="true"><p>I seen <span id="sm" contenteditable="false" class="ts-mention" style="display:inline;border:0;padding:0;margin:0;width:auto">@Zorblax</span> yesterday.</p></div>`,
  );
  const cases = [
    { box: "lx", chip: "lm", rewrite: "I saw Zorblax Quentino yesterday, he was happy. The end." },
    { box: "sk", chip: "sm", rewrite: "I saw @Zorblax yesterday. The end." },
  ];
  for (const c of cases) {
    // The caret at the end of the box (a click there could land on the chip).
    await site.page.evaluate((id) => {
      const box = document.getElementById(id);
      box.focus();
      getSelection().collapse(box.querySelector("p").lastChild, box.querySelector("p").lastChild.data.length);
    }, c.box);
    // Marks start with typing.
    await site.page.keyboard.type(" teh end", { delay: 10 });
    const m = await site.settledMarks();
    const chip = await site.page.evaluate((id) => {
      const el = document.getElementById(id);
      el.kept = true;
      const b = el.getBoundingClientRect();
      return { left: b.left, right: b.right, top: b.top, bottom: b.bottom };
    }, c.chip);
    const over = m.filter((x) => x.x >= chip.left - 1 && x.x < chip.right && x.y >= chip.top - 4 && x.y <= chip.bottom);
    log(
      `mentions ${c.box} marks:`,
      m.map((x) => `${x.kind}@${Math.round(x.x)}`).join(" "),
      "| chip",
      chip.left,
      chip.right,
    );
    expect(m.length > 0 && over.length === 0, `mentions ${c.box}`, "the words get Marks, the mention none");
    await stubModel([c.rewrite]);
    await chargeAndPick(site, `mentions ${c.box}`);
    const after = await site.page.evaluate(
      ([box, id]) => ({
        // The page's CSS makes every [contenteditable] a block, the chip too.
        text: document.getElementById(box).innerText.replace(/\s+/g, " ").trim(),
        kept:
          document.getElementById(id)?.kept === true &&
          document.getElementById(box).contains(document.getElementById(id)),
      }),
      [c.box, c.chip],
    );
    log(`mentions ${c.box} rewrite:`, JSON.stringify(after));
    expect(after.text === c.rewrite, `mentions ${c.box}`, `the box should read the Rewrite (got ${after.text})`);
    expect(after.kept, `mentions ${c.box}`, "the mention should be the same chip");
  }
  await unstubModel();

  // A mention or tag being typed gets no Candidates: they'd cover the page's own list of matches.
  for (const id of ["lx", "ta"]) {
    if (id === "ta")
      await site.page.evaluate(() => document.body.insertAdjacentHTML("beforeend", '<textarea id="ta"></textarea>'));
    await site.page.click(`#${id}`);
    await site.page.keyboard.press("Control+End");
    await site.page.keyboard.type(" @becuase", { delay: 30 });
    const tagged = await site.until(() => site.island(), 1500);
    await site.page.keyboard.type(" becuase", { delay: 30 });
    const plain = await site.until(async () => (await site.island())?.includes("because"), 3000);
    log(
      `mentions typing ${id}:`,
      tagged ? `after @: ${tagged}` : "none after @,",
      plain ? "Candidates for the plain word" : "none for the plain word",
    );
    expect(!tagged && !!plain, `mentions typing ${id}`, "Candidates for the plain word only");
  }
  await site.close();
}
