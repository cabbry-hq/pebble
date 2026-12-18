import { log, sw, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";

// Steps: mark-enter, mark-space.
//
// With "Select the first suggestion" on, the caret just after a flagged word
// opens its fixes with the first one picked. Enter there is the writer ending
// the line, not asking for the fix: it types the new line. Inside the word,
// Enter still takes the fix.
//
// Tab then Space on the word being written takes the fix and types the space,
// so the next word doesn't run on; on a Mark gone back to mid-text, whose
// space is already there, it takes the fix alone.

if (want("mark-enter")) {
  await sw.evaluate(() => chrome.storage.local.set({ autoSelectFirst: true }));
  const site = await sitePage("https://enter.pebble.test/", `<textarea id="box"></textarea>`, "mark-enter");
  const { page } = site;
  const value = () => page.inputValue("#box");

  await page.click("#box");
  await page.keyboard.type("We got teh", { delay: 20 });
  await site.until(async () => (await site.marks()).length > 0, 5000);
  // The caret goes away from the word and back to just after it: its fixes open.
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await wait(200);
  await page.keyboard.press("End");
  const open = await site.until(async () => (await site.island())?.includes("the"), 2000);
  await wait(300);
  const picked = () =>
    page.evaluate(() =>
      [...(document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll("[role=option]") ?? [])]
        .filter((o) => !o.closest("[data-leaving]"))
        .findIndex((o) => o.getAttribute("aria-selected") === "true"),
    );
  log("mark-enter: after the word:", JSON.stringify(await site.island()), "picked:", await picked());
  expect(!!open, "mark-enter", "the caret just after a flagged word should open its fixes");
  await page.keyboard.press("Enter");
  await wait(300);
  const ended = await value();
  log("mark-enter: Enter after the word →", JSON.stringify(ended));
  expect(ended === "We got teh\n", "mark-enter", `Enter after the word should start a new line (got ${ended})`);

  // Inside the word, Enter takes the fix.
  await page.keyboard.press("Backspace");
  // A Mark on the word just typed at waits two seconds after the last key.
  await wait(2500);
  await site.until(async () => (await site.marks()).length > 0, 3000);
  await page.keyboard.press("ArrowLeft");
  const inside = await site.until(async () => (await site.island())?.includes("the"), 2000);
  await wait(300);
  expect(!!inside, "mark-enter", "the caret inside a flagged word should open its fixes");
  await page.keyboard.press("Enter");
  await wait(300);
  const fixed = await value();
  log("mark-enter: Enter inside the word →", JSON.stringify(fixed));
  expect(fixed === "We got the", "mark-enter", `Enter inside the word should take the fix (got ${fixed})`);

  await sw.evaluate(() => chrome.storage.local.set({ autoSelectFirst: false }));
  await site.close();
}

if (want("mark-space")) {
  const site = await sitePage("https://space.pebble.test/", `<textarea id="box"></textarea>`, "mark-space");
  const { page } = site;
  const value = () => page.inputValue("#box");
  const fixes = () => site.until(async () => (await site.island())?.includes("the"), 3000);

  await page.click("#box");
  await page.keyboard.type("We got teh", { delay: 20 });
  // A Mark on the word just typed at waits two seconds after the last key.
  await site.until(async () => (await site.marks()).length > 0, 5000);
  expect(!!(await fixes()), "mark-space", "the caret just after a flagged word should open its fixes");
  // Fast, as a writer going on: Tab to the fix, Space, the next word.
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.type("book", { delay: 20 });
  await wait(300);
  const written = await value();
  log("mark-space: Tab, Space, book after the word →", JSON.stringify(written));
  expect(written === "We got the book", "mark-space", `Space should take the fix and type its space (got ${written})`);

  // Back on a Mark mid-text, with its space after it: one space stays.
  await page.fill("#box", "");
  await page.keyboard.type("We got teh book", { delay: 20 });
  await site.until(async () => (await site.marks()).length > 0, 5000);
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowLeft");
  expect(!!(await fixes()), "mark-space", "the caret back at a flagged word should open its fixes");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await wait(300);
  const mid = await value();
  log("mark-space: Tab, Space on a Mark mid-text →", JSON.stringify(mid));
  expect(mid === "We got the book", "mark-space", `Space mid-text should take the fix alone (got ${mid})`);

  await site.close();
}
