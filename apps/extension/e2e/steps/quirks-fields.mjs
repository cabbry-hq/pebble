import { log, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";

// Steps: skip-boxes, stay-off, late-focus.
//
// Which boxes Pebble stays out of (to-dos 5 and 14 in docs/grammarly-site-quirks.md):
// searches, right-to-left text, and one-line boxes for names, addresses and
// codes. Writing boxes of any size keep it, and so do boxes opted out of
// Grammarly (Slack's message box is one).

if (want("skip-boxes")) {
  const site = await sitePage(
    "https://boxes.pebble.test/",
    `
    <textarea id="plain" placeholder="Write a reply"></textarea>
    <input id="title" placeholder="Add a title" />
    <div id="chat" contenteditable="true" role="textbox" aria-autocomplete="list" style="min-height:0;height:20px;padding:2px"></div>
    <input id="search" type="search" />
    <input id="searchbox" role="searchbox" />
    <textarea id="combo" role="combobox" aria-autocomplete="both"></textarea>
    <form role="search"><input id="inform" /></form>
    <textarea id="gramm" data-gramm="false"></textarea>
    <div data-gramm_editor="false"><div id="optout" contenteditable="true"></div></div>
    <textarea id="rtl" dir="rtl"></textarea>
    <label>First name <input id="first" /></label>
    <input id="email" placeholder="Email" />
    <input id="promo" name="promo_code" />
    `,
  );
  const typo = "I recieve teh letter";
  const check = async (id, helped) => {
    await site.page.click(`#${id}`);
    await site.page.keyboard.type(typo, { delay: 10 });
    const m = helped ? await site.until(async () => (await site.marks()).length, 4000) : (await wait(1500), 0);
    const count = helped ? m : (await site.marks()).length;
    log(`skip-boxes ${id}:`, count, "Marks");
    expect(helped ? count > 0 : count === 0, `skip-boxes ${id}`, helped ? "should get Marks" : "should get no Marks");
    // Move on with the box emptied, so its Marks don't carry over.
    await site.page.keyboard.press("Control+A");
    await site.page.keyboard.press("Delete");
    await wait(200);
  };
  for (const id of ["plain", "title", "chat", "gramm", "optout"]) await check(id, true);
  for (const id of ["search", "searchbox", "combo", "inform", "rtl", "first", "email", "promo"]) await check(id, false);
  await site.close();
}

if (want("stay-off")) {
  // To-do 3: a typing test gets nothing mounted; the same page elsewhere gets help.
  for (const [url, helped] of [
    ["https://monkeytype.com/", false],
    ["https://typing.pebble.test/", true],
  ]) {
    const site = await sitePage(url, `<textarea id="words"></textarea>`);
    await site.page.click("#words");
    await site.page.keyboard.type("I recieve teh letter", { delay: 10 });
    const got = helped ? await site.until(async () => (await site.marks()).length, 4000) : (await wait(1500), 0);
    const mounted = await site.page.evaluate(() => !!document.querySelector("pebble-island"));
    log(`stay-off ${url}:`, mounted ? `mounted, ${got} Marks` : "nothing mounted");
    expect(helped ? got > 0 : !mounted, `stay-off ${url}`, helped ? "should get Marks" : "should mount nothing");
    await site.close();
  }
}

if (want("late-focus")) {
  // To-do 10: focus no event tells of. An autofocus box has focus before Pebble listens,
  // and a box focused first and made editable after never sends another focusin.
  for (const [label, html] of [
    ["autofocus", `<textarea id="box" autofocus></textarea>`],
    [
      "made editable",
      `<div id="box" tabindex="0"></div>
      <script>
        const box = document.getElementById("box");
        box.focus();
        setTimeout(() => (box.contentEditable = "true"), 1500);
      </script>`,
    ],
  ]) {
    const site = await sitePage("https://late.pebble.test/", html, "late-focus");
    await wait(2000);
    const focused = await site.page.evaluate(() => document.activeElement?.id);
    await site.page.keyboard.type("I recieve teh letter", { delay: 10 });
    const got = await site.until(async () => (await site.marks()).length, 3000);
    log(`late-focus ${label}:`, focused === "box" ? "focus in the box," : "focus elsewhere,", got, "Marks");
    expect(focused === "box" && got > 0, `late-focus ${label}`, "typing without a click should get Marks");
    await site.close();
  }
}
