import { log, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";

// Steps: esc-keys.
//
// Pebble takes Esc only when it does something the writer sees. A first Esc
// closes the Candidates, and a second one on the same word offers to learn it;
// a second Esc anywhere else (the writer typed on, or moved the caret) is the
// page's. A page's own made-up Escape never closes the Island, so it isn't
// Pebble's either: it reaches the page's listeners untouched.

/** The page's own listener, after Pebble's in the event's path: what reached it (an Esc Pebble takes doesn't). */
const EAR = `<script>
  window.heard = [];
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") heard.push((e.isTrusted ? "real" : "fake") + (e.defaultPrevented ? ":taken" : ""));
  });
</script>`;

if (want("esc-keys")) {
  const site = await sitePage("https://esc.pebble.test/", `${EAR}<textarea id="box"></textarea>`, "esc-keys");
  const { page } = site;
  const heard = () => page.evaluate(() => window.heard.splice(0));
  const candidates = async () =>
    (await site.until(async () => (await site.island())?.includes("because"), 3000)) ?? false;

  await page.click("#box");
  await page.keyboard.type("Hello becuase", { delay: 20 });
  expect(await candidates(), "esc-keys", "typing a typo should show Candidates");

  // A fake Escape: the Island stays, and the page hears it as it was sent.
  await heard();
  await page.evaluate(() =>
    document.getElementById("box").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })),
  );
  await wait(300);
  const fake = await heard();
  const stays = !!(await site.island());
  log("esc-keys: a fake Escape:", JSON.stringify(fake), "Island stays:", stays);
  expect(stays, "esc-keys", "a fake Escape must not close the Island");
  expect(fake.join() === "fake", "esc-keys", `the page should hear its own Escape untouched (got ${fake})`);

  // The writer's Esc closes the Candidates: Pebble's.
  await page.keyboard.press("Escape");
  const closed = await site.until(async () => !(await site.island()), 2000);
  const first = await heard();
  log("esc-keys: Esc over the Candidates:", JSON.stringify(first), "closed:", closed);
  expect(closed && first.length === 0, "esc-keys", "Esc should close the Candidates, and be Pebble's");

  // Typed on, then Esc within the learn window: nothing to show, so the page's.
  await page.keyboard.type(" ", { delay: 20 });
  await page.keyboard.press("Escape");
  await wait(300);
  const typedOn = await heard();
  log("esc-keys: Esc after typing on:", JSON.stringify(typedOn), "Island:", await site.island());
  expect(typedOn.join() === "real", "esc-keys", `Esc after typing on should be the page's (got ${typedOn})`);

  // A new typo, dismissed; the caret moves away (onto "Hello", no Mark there); Esc is the page's again.
  await page.keyboard.type("recieve", { delay: 20 });
  await site.until(async () => (await site.island())?.includes("receive"), 3000);
  await page.keyboard.press("Escape");
  await site.until(async () => !(await site.island()), 2000);
  await heard();
  await page.keyboard.press("Home");
  await page.keyboard.press("Escape");
  await wait(300);
  const moved = await heard();
  log("esc-keys: Esc after the caret moved:", JSON.stringify(moved), "Island:", await site.island());
  expect(moved.join() === "real", "esc-keys", `Esc after the caret moved should be the page's (got ${moved})`);

  // Esc twice on one word: the second offers to learn it, and is Pebble's.
  await page.keyboard.press("End");
  await page.keyboard.type(" wierd", { delay: 20 });
  await site.until(async () => (await site.island())?.includes("weird"), 3000);
  await page.keyboard.press("Escape");
  await site.until(async () => !(await site.island()), 2000);
  await heard();
  await page.keyboard.press("Escape");
  const learn = await site.until(async () => (await site.island())?.match(/learn|add/i), 2000);
  const second = await heard();
  log("esc-keys: Esc twice on one word:", JSON.stringify(second), "Island:", await site.island());
  expect(!!learn && second.length === 0, "esc-keys", "a second Esc on the same word should offer to learn it");
  await page.keyboard.press("Escape");
  await site.close();
}
