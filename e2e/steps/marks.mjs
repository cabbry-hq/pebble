import { log, page, island, shot, wait, want } from "../harness.mjs";

// Steps: marks.

// Marks: underlines under misspellings and grammar slips, help on hover and on caret entry.
if (want("marks")) {
  const marks = () =>
    page.evaluate(() => {
      const sr = document.querySelector("pebble-island")?.shadowRoot;
      return [...(sr?.querySelectorAll(".pebble-marks .content > div") ?? [])].map((el) => {
        const b = el.firstElementChild?.getBoundingClientRect();
        return { kind: el.className.split(" ")[0], x: b?.x ?? 0, y: b?.y ?? 0, w: b?.width ?? 0, h: b?.height ?? 0 };
      });
    });
  // Polled until the layer agrees twice running: headless paints slowly while the Island is up.
  const settled = async (n, label, ok = () => true) => {
    let m = [];
    let last = "";
    for (let t = 0; t < 8000; t += 150) {
      m = await marks();
      const key = JSON.stringify(m);
      if (m.length === n && key === last && ok(m)) break;
      last = key;
      await wait(150);
    }
    log(`${label}:`, m.map((x) => `${x.kind}@${Math.round(x.x)},${Math.round(x.y)}w${Math.round(x.w)}`).join(" "));
    if (m.length !== n || !ok(m)) throw new Error(`${label}: expected ${n} Marks, got ${m.length}`);
    return m;
  };
  const text = "I recieve the letter becuase their is alot of work. He go to school.";
  for (const id of ["ta", "ce"]) {
    await page.click(`#${id}`);
    if (id === "ta") await page.fill("#ta", text);
    else
      await page.evaluate((t) => {
        document.querySelector("#ce").textContent = t;
        document.querySelector("#ce").dispatchEvent(new InputEvent("input", { bubbles: true }));
      }, text);
    // Caret to the start, away from any Mark.
    await page.keyboard.press("Control+Home");
    const m = await settled(5, `${id}: marks`);
    await shot(`marks-${id}`);
    const spellcheck = await page.getAttribute(`#${id}`, "spellcheck");
    log(`${id}: spellcheck=${spellcheck}`);
    // Hover the first Mark: the Island opens with its corrections.
    await page.mouse.move(m[0].x + m[0].w / 2, m[0].y + m[0].h / 2);
    await wait(500);
    log(`${id}: hover:`, (await island())?.text ?? "(hidden)");
    await shot(`marks-${id}-hover`);
    // Away: it closes.
    await page.mouse.move(5, 5);
    await wait(900);
    log(`${id}: away:`, (await island())?.text ?? "(hidden)");
    // A grammar Mark's fixes come after a label saying what kind of slip it is.
    const g = m.find((x) => x.kind === "grammar");
    await page.mouse.move(g.x + g.w / 2, g.y + g.h / 2);
    await wait(500);
    const grammarHelp = (await island())?.text ?? "(hidden)";
    log(`${id}: grammar hover:`, grammarHelp);
    if (!grammarHelp.startsWith("Wrong word")) throw new Error("grammar: expected the 'Wrong word' label first");
    await page.mouse.move(5, 5);
    await wait(900);
  }
  // Caret entry: arrow keys into "becuase" open the Island; Tab+Enter fixes it.
  await page.click("#ta");
  await page.keyboard.press("Control+Home");
  await settled(5, "ta: marks again");
  for (let i = 0; i < 23; i++) await page.keyboard.press("ArrowRight");
  await wait(400);
  const help = (await island())?.text ?? "(hidden)";
  log("caret in becuase:", help);
  if (!help.includes("because")) throw new Error("caret entry: expected the Island with 'because'");
  await page.keyboard.press("Tab");
  await wait(150);
  await page.keyboard.press("Enter");
  await wait(600);
  const picked = await page.inputValue("#ta");
  log("after pick:", picked);
  if (!picked.includes("letter because their")) throw new Error("pick: expected 'because' in place");
  const picked4 = await settled(4, "ta: marks after pick");
  // Typing keeps Marks in place (shifted), then the next pause checks again.
  await page.keyboard.press("Control+Home");
  await page.keyboard.type("Well, ", { delay: 40 });
  const shifted = await settled(4, "marks after typing in front", (m) => m[0].x > picked4[0].x + 20);
  // Esc on a Mark's help ignores it: the underline goes and doesn't come back.
  const before = shifted.length;
  await page.mouse.move(shifted[0].x + shifted[0].w / 2, shifted[0].y + shifted[0].h / 2);
  await wait(500);
  await page.keyboard.press("Escape");
  await settled(before - 1, "after Esc on a Mark");
  await page.mouse.move(5, 5);
}
