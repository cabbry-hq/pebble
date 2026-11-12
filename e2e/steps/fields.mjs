import { sw, log, page, island, shot, wait, want } from "../harness.mjs";

// Steps: outside, autoselect, words.

// First, on a page no other step has touched.
if (want("outside")) {
  // Light dismiss: a press outside the Island closes it, the writer's own field included.
  // Shown means seen (opacity above 0). Polled: headless draws the Island's
  // backdrop blur in software, so fades take several times longer than on screen.
  const seen = () =>
    page.evaluate(() =>
      [...(document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".island") ?? [])].some(
        (el) => Number(getComputedStyle(el).opacity) > 0,
      ),
    );
  const expectShown = async (label, shown) => {
    await wait(150);
    for (let t = 0; t < 2000 && (await seen()) !== shown; t += 100) await wait(100);
    const text = (await seen()) ? (await island())?.text : undefined;
    log(`${label}:`, text ?? "(hidden)");
    if (!!text !== shown) throw new Error(`${label}: expected the Island ${shown ? "shown" : "hidden"}`);
  };
  const composer = async () => {
    await page.keyboard.down("Alt");
    await wait(40);
    await page.keyboard.up("Alt");
    await expectShown("composer open", true);
  };
  await page.click("#ta");
  await page.fill("#ta", "");
  await wait(300);
  await composer();
  await page.click("#ta");
  await expectShown("composer, press in the field", false);
  await composer();
  await page.click("h3");
  await expectShown("composer, press on the page", false);
  // Candidates stay while the caret stays in their word, and go when it leaves.
  await page.click("#ta");
  await page.keyboard.type("becuase", { delay: 30 });
  await expectShown("candidates", true);
  const box = await page.locator("#ta").boundingBox();
  await page.mouse.click(box.x + box.width - 8, box.y + box.height - 8); // past the end: same word
  await expectShown("candidates, press at the word's end", true);
  await page.click("h3");
  await expectShown("candidates, press on the page", false);
  await page.fill("#ta", "");
}

if (want("autoselect")) {
  // "Select the first suggestion": the first Candidate is picked as it shows, Enter takes it.
  await sw.evaluate(() => chrome.storage.local.set({ autoSelectFirst: true }));
  const picked = () =>
    page.evaluate(() =>
      [...document.querySelector("pebble-island").shadowRoot.querySelectorAll("[role=option]")].findIndex(
        (o) => o.getAttribute("aria-selected") === "true",
      ),
    );
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("go becuase", { delay: 30 });
  await wait(600);
  log("autoselect island:", (await island())?.text, "| picked:", await picked());
  if ((await picked()) !== 0) throw new Error("autoselect: the first Candidate should be picked");
  await page.keyboard.press("Enter");
  await wait(300);
  const after = await page.inputValue("#ta");
  log("autoselect after Enter:", JSON.stringify(after));
  if (after !== "go because") throw new Error("autoselect: Enter should take the first Candidate");
  await page.keyboard.type(" tommorow", { delay: 30 });
  await wait(600);
  await page.keyboard.press("Tab");
  await wait(200);
  log("autoselect Tab picks:", await picked());
  if ((await picked()) !== 1) throw new Error("autoselect: Tab should move to the second Candidate");
  await page.keyboard.press("Escape");
  await sw.evaluate(() => chrome.storage.local.set({ autoSelectFirst: false }));
  await page.fill("#ta", "");
  await page.keyboard.type("go becuase", { delay: 30 });
  await wait(600);
  log("autoselect off, picked:", await picked());
  if ((await picked()) !== -1) throw new Error("autoselect off: nothing should be picked");
  await page.keyboard.press("Escape");
  await page.fill("#ta", "");
}

if (want("words")) {
  log("== textarea Candidates");
  await page.click("#ta");
  await page.keyboard.type("I relly want to go becuase", { delay: 40 });
  await wait(500);
  log("island:", await island());
  await shot("01-candidates");
  await page.keyboard.press("Tab");
  await wait(300);
  log("after Tab:", await island());
  await shot("02-pick-mode");
  await page.keyboard.press("Tab");
  await wait(250);
  await page.keyboard.press("Enter");
  await wait(300);
  log("textarea now:", JSON.stringify(await page.inputValue("#ta")), "island:", await island());

  log("== digit picks while typing");
  await page.keyboard.type(" tommorow", { delay: 40 });
  await wait(400);
  log("island:", await island());
  await page.keyboard.press("Tab");
  await page.keyboard.press("1");
  await wait(300);
  log("textarea now:", JSON.stringify(await page.inputValue("#ta")));

  log("== Space accepts and types");
  await page.keyboard.type(" freind", { delay: 40 });
  await wait(400);
  await page.keyboard.press("Tab");
  await page.keyboard.press("Space");
  await page.keyboard.type("ok", { delay: 30 });
  await wait(300);
  log("textarea now:", JSON.stringify(await page.inputValue("#ta")));

  log("== Tab passes through when nothing to offer");
  await page.click("#in");
  await page.keyboard.type("hello", { delay: 30 });
  await wait(300);
  log("island:", await island());
  await page.keyboard.press("Tab");
  log("focused after Tab:", await page.evaluate(() => document.activeElement?.id));

  log("== Esc twice → learn");
  await page.click("#in");
  await page.keyboard.press("End");
  await page.keyboard.type(" Injamul", { delay: 40 });
  await wait(400);
  log("island:", await island());
  await page.keyboard.press("Escape");
  await wait(150);
  log("after Esc:", await island());
  await page.keyboard.press("Escape");
  await wait(350);
  log("after Esc Esc:", await island());
  await shot("03-learn");
  await page.keyboard.press("Enter");
  await wait(500);
  log("after Enter:", await island());
  const words = await sw.evaluate(() => chrome.storage.local.get("personalWords"));
  log("personal words:", JSON.stringify(words));

  log("== contenteditable");
  await page.click("#ce");
  await page.keyboard.type("This is definately rich text", { delay: 35 });
  await page.keyboard.press("Backspace"); // nothing
  await wait(100);
  for (const _ of "rich text") await page.keyboard.press("Backspace");
  await wait(400);
  log("island:", await island());
  await shot("04-contenteditable");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  await wait(300);
  log("ce now:", JSON.stringify(await page.innerText("#ce")));

  log("== a tall box with its own list: at the word, not the box's top");
  // X's composer lists @mentions itself, so it reads like a search box; five
  // lines down, the box's top edge is far from the word being typed.
  await page.evaluate(() => {
    const el = document.getElementById("mention");
    el.innerHTML = "<div>One</div><div>Two</div><div>Three</div><div>Four</div><div><br></div>";
    el.scrollIntoView({ block: "center" }); // clear of the fixed field at the bottom
    el.focus({ preventScroll: true });
    const r = document.createRange();
    r.setStart(el.lastElementChild, 0);
    getSelection().removeAllRanges();
    getSelection().addRange(r);
  });
  await page.keyboard.type("recieve", { delay: 30 });
  await wait(600);
  const tall = await island();
  const line = await page.evaluate(() => {
    const r = getSelection().getRangeAt(0).getBoundingClientRect();
    return { top: Math.round(r.top), bottom: Math.round(r.bottom) };
  });
  log("island:", tall, "word line:", line);
  if (!tall?.text) throw new Error("tall box: expected Candidates");
  const gap = Math.min(Math.abs(tall.y + tall.h - line.top), Math.abs(tall.y - line.bottom));
  if (gap > 24) throw new Error(`tall box: the Island should sit at the word's line, ${gap}px away`);
  await shot("04b-tall-own-list");
  await page.keyboard.press("Escape");

  log("== password ignored");
  await page.click("#pw");
  await page.keyboard.type("becuase", { delay: 30 });
  await wait(400);
  log("island:", await island());

  log("== near the bottom: flips above");
  await page.click("#bottom");
  await page.keyboard.type("recieve", { delay: 30 });
  await wait(500);
  const box = await page.locator("#bottom").boundingBox();
  log("island:", await island(), "field top:", Math.round(box.y));
  await shot("05-flip-top");
}
