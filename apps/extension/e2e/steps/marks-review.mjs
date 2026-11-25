import { BENCH, island, log, page, sw, wait, want } from "../harness.mjs";

// Steps: markreview.
//
// Marks cases from the review of d14f4e4..8ae0844: a Mark on the word just
// typed, grammar across formatting, a pick after focus left the Field, an
// editor swapping its nodes while help is open, and a grammar setting changed.

const marks = () =>
  page.evaluate(() => {
    const layer = document.querySelector("pebble-island")?.shadowRoot?.querySelector(".pebble-marks");
    if (!layer || layer.querySelector(".clip").style.display === "none") return [];
    return [...layer.querySelectorAll(".content > div")].map((el) => {
      const b = el.firstElementChild?.getBoundingClientRect();
      return { kind: el.classList[0], x: b?.x ?? 0, y: b?.y ?? 0, w: b?.width ?? 0, h: b?.height ?? 0 };
    });
  });

const until = async (ok, ms = 6000) => {
  for (let t = 0; t < ms; t += 100) {
    if (await ok()) return true;
    await wait(100);
  }
  return false;
};

/** A fresh Field at the bottom left, with a button beside it. */
const mount = (html) =>
  page.evaluate((html) => {
    document.querySelector("#review")?.remove();
    const box = document.createElement("div");
    box.id = "review";
    box.lang = "en";
    box.style.cssText =
      "position:fixed;left:20px;bottom:20px;width:440px;font:16px system-ui;z-index:5;background:#fff";
    box.innerHTML = `${html}<button>Other</button>`;
    document.body.append(box);
    box.firstElementChild.style.cssText += ";display:block;width:420px;min-height:50px;";
  }, html);

/** Write into the Field as the page would, then put the caret at the start. */
const write = async (text, rich = false) => {
  await page.click("#review > :first-child");
  await page.evaluate(
    ([text, rich]) => {
      const el = document.querySelector("#review > :first-child");
      if (rich) el.innerHTML = text;
      else el.value = text;
      el.dispatchEvent(new InputEvent("input", { bubbles: true }));
    },
    [text, rich],
  );
  await page.keyboard.press("Control+Home");
};

const fieldText = () =>
  page.evaluate(() => {
    const el = document.querySelector("#review > :first-child");
    return el.value ?? el.textContent;
  });

const hoverAndPick = async (m, expect) => {
  await page.mouse.move(m.x + m.w / 2, m.y + m.h / 2);
  const up = await until(async () => ((await island())?.text ?? "").includes(expect), 3000);
  if (!up) return `no help with "${expect}" (${(await island())?.text ?? "hidden"})`;
  return null;
};

const pick = async () => {
  await page.locator("pebble-island >> [role=option]").first().click();
  await wait(400);
};

if (want("markreview")) {
  // A fresh visit: a Mark ignored with Esc stays away for the rest of the visit
  // (GLOSSARY.md), and "marks" ignores the same "recieve" these cases need.
  await page.goto(BENCH);
  const bad = [];
  const check = (name, problem) => {
    log(`  ${problem ? "FAIL" : "ok  "} ${name}${problem ? `: ${problem}` : ""}`);
    if (problem) bad.push(name);
  };

  // 2. Grammar across formatting: its help opens, and the pick fixes the phrase.
  await mount(`<div contenteditable="true"></div>`);
  await write("<p>I think we use the old printer for all <b>intensive</b> purposes at the office.</p>", true);
  {
    const ok = await until(async () => (await marks()).some((m) => m.kind === "grammar"));
    const g = (await marks()).find((m) => m.kind === "grammar");
    let problem = ok ? await hoverAndPick(g, "intents") : "no grammar Mark";
    if (!problem) {
      await pick();
      const text = await fieldText();
      if (!text.includes("for all intents and purposes")) problem = `text now "${text}"`;
    }
    check("grammar across formatting can be fixed", problem);
  }
  await page.mouse.move(5, 5);
  await wait(900);

  // 3. Focus leaves for a button, then a Mark's help is picked from.
  await mount(`<textarea></textarea>`);
  await write("I recieve it.");
  {
    const ok = await until(async () => (await marks()).length === 1);
    await page.focus("#review button");
    let problem = ok ? await hoverAndPick((await marks())[0], "receive") : "no Mark";
    if (!problem) {
      await pick();
      const text = await fieldText();
      if (text !== "I receive it.") problem = `text now "${text}"`;
    }
    check("a pick after focus left the Field still fixes it", problem);
  }
  await page.mouse.move(5, 5);
  await wait(900);

  // 4. The editor swaps the nodes holding the text while help is open.
  await mount(`<div contenteditable="true"></div>`);
  await write("<p>I recieve it.</p>", true);
  {
    const ok = await until(async () => (await marks()).length === 1);
    let problem = ok ? await hoverAndPick((await marks())[0], "receive") : "no Mark";
    if (!problem) {
      await page.evaluate(() => {
        const p = document.querySelector("#review [contenteditable] p");
        p.replaceWith(p.cloneNode(true));
      });
      await wait(300);
      await pick();
      const text = await fieldText();
      if (text !== "I receive it.") problem = `text now "${text}"`;
    }
    check("help still fixes the word after the editor swapped its nodes", problem);
  }
  await page.mouse.move(5, 5);
  await wait(900);

  // 5. Grammar turned off in another tab: its Marks go without an edit, and come back.
  await mount(`<textarea></textarea>`);
  await write("I think their is a cat sleeping in the garden behind the house.");
  {
    const hasGrammar = async () => (await marks()).some((m) => m.kind === "grammar");
    let problem = (await until(hasGrammar)) ? null : "no grammar Mark";
    if (!problem) {
      await sw.evaluate(() => chrome.storage.local.set({ grammarEnabled: false }));
      if (!(await until(async () => !(await hasGrammar()), 3000)))
        problem = "grammar Mark stayed after turning grammar off";
      await sw.evaluate(() => chrome.storage.local.set({ grammarEnabled: true }));
      if (!problem && !(await until(hasGrammar, 3000))) problem = "grammar Mark didn't come back";
    }
    check("turning grammar off and on updates Marks at once", problem);
  }

  // 1. Type a misspelling and stop with the caret on it: it shows once typing has paused.
  // Last, so the check is quick (the grammar checker loaded) and the Mark really is held back.
  await mount(`<textarea></textarea>`);
  await page.click("#review textarea");
  await page.keyboard.type("I saw teh", { delay: 40 });
  check(
    "a Mark on the word just typed shows after a pause",
    (await until(async () => (await marks()).length === 1, 5000)) ? null : "never shown",
  );

  await page.evaluate(() => document.querySelector("#review")?.remove());
  log(`markreview: ${bad.length ? `${bad.length} failed` : "all passed"}`);
  if (bad.length) throw new Error(`markreview: ${bad.join("; ")}`);
}
