import { log, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";

// Steps: ime.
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
