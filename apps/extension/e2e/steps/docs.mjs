import fs from "node:fs";
import path from "node:path";
import { ctx, extId, island, log, SHOTS, sw, wait, want } from "../harness.mjs";
import { liveModel, useLiveModel } from "../model.mjs";

// Steps: docs.
//
// Google Docs without anyone's login: the built extension against a stand-in
// page served at a Docs address (docs-stand-in.html says what it stands in
// for). Real Docs is checked by hand; this keeps Pebble's side of it honest.

if (want("docs")) {
  const html = fs.readFileSync(path.join(import.meta.dirname, "../docs-stand-in.html"));
  await ctx.route("https://docs.google.com/**", (route) => route.fulfill({ contentType: "text/html", body: html }));
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && log("  [docs page error]", m.text()));
  page.on("pageerror", (e) => log("  [docs pageerror]", e.message));
  await page.goto("https://docs.google.com/document/d/pebble-e2e/edit");

  const shot = (name) => page.screenshot({ path: path.join(SHOTS, `docs-${name}.png`) });
  const until = async (ok, ms = 8000) => {
    for (let t = 0; t < ms; t += 100) {
      if (await ok()) return true;
      await wait(100);
    }
    return false;
  };
  const expect = (ok, what) => {
    if (!ok) throw new Error(`docs: ${what}`);
  };
  const text = () => page.evaluate(() => window.standIn.text().slice(1, -1));
  const boxOf = (word) =>
    page.evaluate((word) => {
      const at = window.standIn.text().indexOf(word);
      return window.standIn.boxOf(at, at + word.length);
    }, word);
  const marks = () =>
    page.evaluate(() => {
      const layer = document.querySelector("pebble-island")?.shadowRoot?.querySelector(".pebble-marks");
      if (!layer || layer.querySelector(".clip").style.display === "none") return [];
      // A Mark with no box (text not drawn, or text Pebble can't write to) isn't shown.
      return [...layer.querySelectorAll(".content > div")]
        .map((el) => {
          const b = el.firstElementChild?.getBoundingClientRect();
          return { kind: el.classList[0], x: b?.x ?? 0, y: b?.y ?? 0, w: b?.width ?? 0, h: b?.height ?? 0 };
        })
        .filter((m) => m.w > 0);
    });
  // Shown means on screen: an Island not placed yet waits off it, its text already in.
  const shows = (word) =>
    until(async () => {
      const at = await island(page);
      return !!at?.text.includes(word) && at.y >= 0;
    }, 4000);

  // Pebble's script in the page's own world ran before the page's: the page annotates its drawing for it.
  expect(
    await until(() => page.evaluate(() => !!document.querySelector(".kix-canvas-tile-text"))),
    "no annotated page",
  );
  const asked = await page.evaluate(() => window._docs_annotate_canvas_by_ext);
  log("docs: annotated for", asked === extId ? "Pebble's own id" : asked);
  expect(asked === extId, "the page should be asked with Pebble's id");

  log("== docs: Candidates");
  const sheet = await page.locator(".kix-page-paginated").boundingBox();
  // The page focuses its typing box as it loads, as Docs does: Pebble is there before the first key.
  expect(await until(() => page.evaluate(() => !!document.querySelector("pebble-island"))), "Pebble never came");
  await page.mouse.click(sheet.x + 60, sheet.y + 50);
  await page.keyboard.type("I have ", { delay: 40 });
  // The page has drawn the line by now; the word typed next is not in that drawing yet.
  await wait(1000);
  await page.keyboard.type("nolij", { delay: 40 });
  expect(await shows("knowledge"), "expected Candidates for 'nolij'");
  const bar = await island(page);
  const word = await boxOf("nolij");
  log("island:", bar, "word:", JSON.stringify(word));
  await shot("01-candidates");
  expect(Math.abs(bar.x - word.x) < 3, `the Island should start at the word (${bar.x} against ${word.x})`);
  expect(bar.y > word.y && bar.y - (word.y + word.h) < 40, "the Island should sit under the word's line");
  await page.keyboard.press("Tab");
  await wait(250);
  await page.keyboard.press("Enter");
  await until(async () => !(await text()).includes("nolij"), 2000);
  log("text now:", JSON.stringify(await text()));
  expect((await text()) === "I have knowledge", "Tab, Enter should put the first Candidate in");

  await page.keyboard.type(" tommorow", { delay: 40 });
  expect(await shows("tomorrow"), "expected Candidates for 'tommorow'");
  await page.keyboard.press("Tab");
  await page.keyboard.press("1");
  await until(async () => (await text()).endsWith("tomorrow"), 2000);
  log("after Tab 1:", JSON.stringify(await text()));
  expect((await text()) === "I have knowledge tomorrow", "a digit should pick");

  await page.keyboard.type(" freind", { delay: 40 });
  expect(await shows("friend"), "expected Candidates for 'freind'");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await wait(400);
  await page.keyboard.type("ok", { delay: 30 });
  await wait(300);
  log("after Tab Space:", JSON.stringify(await text()));
  expect((await text()) === "I have knowledge tomorrow friend ok", "Space should pick and type a space");

  log("== docs: a Snippet");
  await sw.evaluate(() =>
    chrome.storage.local.set({ snippets: [{ id: "a", trigger: "addr", text: "221B Baker Street, London" }] }),
  );
  await wait(300);
  await page.keyboard.press("Control+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("Ship to ;addr", { delay: 40 });
  expect(await shows("221B"), ";addr should offer the address");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await until(async () => (await text()).includes("London"), 2000);
  log("text now:", JSON.stringify(await text()));
  expect((await text()) === "Ship to 221B Baker Street, London", "the Snippet should replace its mark and name");

  log("== docs: Marks");
  const slips = ["recieve", "becuase", "their", "alot", "go"];
  await page.evaluate(() =>
    window.standIn.load(
      "The first sentence is only here so that the second one starts on the next line of this page. " +
        "I recieve the letter becuase their is alot of work. He go to school.",
    ),
  );
  expect(await until(async () => (await marks()).length === slips.length), `expected ${slips.length} Marks`);
  await wait(400);
  const onTheirWords = async (label) => {
    const drawn = await marks();
    for (const [i, slip] of slips.entries()) {
      const want = await boxOf(slip);
      const got = drawn[i];
      log(`${label}: ${got.kind}@${Math.round(got.x)},${Math.round(got.y)}w${Math.round(got.w)}`, `"${slip}"`);
      expect(Math.abs(got.x - want.x) < 2 && Math.abs(got.w - want.w) < 2, `${label}: "${slip}" is off its word`);
      expect(got.y >= want.y && got.y < want.y + want.h + 4, `${label}: "${slip}" is off its line`);
    }
    return drawn;
  };
  await onTheirWords("mark");
  await shot("02-marks");
  // The document scrolls inside its own box: the Marks go with their words.
  await page.mouse.move(sheet.x + 300, sheet.y + 300);
  await page.mouse.wheel(0, 90);
  await wait(500);
  expect((await page.evaluate(() => document.querySelector(".kix-appview-editor").scrollTop)) === 90, "didn't scroll");
  const drawn = await onTheirWords("scrolled");

  // Hover a Mark and press its fix: the word changes, the caret stays at the document's start.
  await page.mouse.move(drawn[0].x + drawn[0].w / 2, drawn[0].y + drawn[0].h / 2);
  expect(await shows("receive"), "hovering a Mark should open its help");
  await shot("03-mark-help");
  const fix = await page.evaluate(() => {
    const sr = document.querySelector("pebble-island").shadowRoot;
    const r = [...sr.querySelectorAll("[role=option]")]
      .find((o) => o.textContent.includes("receive"))
      ?.getBoundingClientRect();
    return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(fix.x, fix.y);
  expect(
    await until(async () => (await text()).includes("I receive the letter"), 3000),
    "the pressed fix should go in",
  );
  const caret = await page.evaluate(() => window.standIn.selection());
  log("after the fix, caret:", JSON.stringify(caret));
  expect(caret.start === 1 && caret.end === 1, "the caret should be back where the writer had it");
  await page.mouse.move(5, 5);
  expect(await until(async () => (await marks()).length === slips.length - 1), "one Mark fewer after the fix");

  // The caret going into a marked word opens its help; Tab, Enter fixes it.
  const at = await page.evaluate(() => window.standIn.text().indexOf("becuase"));
  for (let i = 0; i < at + 2; i++) await page.keyboard.press("ArrowRight");
  expect(await shows("because"), "the caret in a marked word should open its help");
  await page.keyboard.press("Tab");
  await wait(150);
  await page.keyboard.press("Enter");
  expect(
    await until(async () => (await text()).includes("letter because their"), 3000),
    "Tab, Enter should fix the word",
  );
  log("text now:", JSON.stringify((await text()).slice(-68)));

  log("== docs: a header");
  // Docs selects only in the part of the document the caret is in, so that is where Marks show.
  await page.mouse.move(sheet.x + 300, sheet.y + 300);
  await page.mouse.wheel(0, -90);
  await page.evaluate(() => window.standIn.load("The body has a mispeling in it.", "Hedder wrod"));
  const shown = async (words) => {
    const want = await Promise.all(words.map(boxOf));
    return until(async () => {
      const got = await marks();
      return got.length === want.length && got.every((m, i) => Math.abs(m.x - want[i].x) < 2 && m.y >= want[i].y);
    });
  };
  expect(await shown(["mispeling"]), "from the body, only the body's Mark should show");
  await shot("04-header-from-body");
  const inHeader = await boxOf("wrod");
  await page.mouse.click(inHeader.x + inHeader.w + 2, inHeader.y + 12);
  expect(await shown(["Hedder", "wrod"]), "from the header, only the header's Marks should show");
  // The press left the caret in "wrod": its help opens there, before the header's Marks had boxes.
  expect(await shows("word"), "the caret in the header's Mark should open its help");
  await page.mouse.move(inHeader.x + inHeader.w / 2, inHeader.y + 12);
  expect(await shows("word"), "hovering the header's Mark should open its help");
  const headerFix = await page.evaluate(() => {
    const sr = document.querySelector("pebble-island").shadowRoot;
    const r = [...sr.querySelectorAll("[role=option]")]
      .find((o) => o.textContent.replace(/^\d+/, "").trim() === "word")
      ?.getBoundingClientRect();
    return r && { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.mouse.click(headerFix.x, headerFix.y);
  expect(
    await until(() => page.evaluate(() => window.standIn.text().endsWith("Hedder word\n")), 3000),
    "the fix should go into the header",
  );
  log("header now:", JSON.stringify(await page.evaluate(() => window.standIn.text().split("\u0003")[2])));
  await page.mouse.move(5, 5);
  await shot("05-header");

  log("== docs: a code block");
  // To-do 15: Docs hands a code block over between U+EC03 and U+EC02. Its words get no Mark.
  await page.evaluate(() => window.standIn.load("A mispeling here.\n\uEC03fnuction mispeling()\n\uEC02"));
  expect(await shown(["mispeling"]), "only the paragraph's word should get a Mark, not the code's");
  await shot("05b-code-block");

  if (liveModel && (!process.argv.slice(2).length || want("ai"))) {
    log("== docs: Charge → Rewrites");
    await useLiveModel({ writingMode: "replace" });
    await page.evaluate(() =>
      window.standIn.load("Keep this line.\ni relly want to go their tommorow but i dont no if i can"),
    );
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" make it", { delay: 20 });
    await page.keyboard.press("Escape");
    await page.keyboard.down("Alt");
    await wait(1000);
    await page.keyboard.up("Alt");
    expect(await until(async () => !!(await island(page))?.text.includes("to refine"), 20000), "expected Rewrites");
    log("rewrites:", (await island(page)).text);
    await shot("06-rewrites");
    await page.keyboard.press("1");
    expect(await until(async () => !(await text()).includes("relly"), 3000), "a number should put the Rewrite in");
    const now = await text();
    log("text now:", JSON.stringify(now));
    expect(now.startsWith("Keep this line.\n"), "only the caret's paragraph is rewritten");
    expect(
      (await page.evaluate(() => document.activeElement?.className)) === "docs-texteventtarget-iframe",
      "focus stays in the document",
    );
    await page.keyboard.press("Escape");
  }
  await shot("07-end");
  await page.close();
  await ctx.unroute("https://docs.google.com/**");
}
