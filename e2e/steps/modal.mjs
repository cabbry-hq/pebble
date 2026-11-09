import { log, page, island, shot, wait, want } from "../harness.mjs";

// Steps: modal.

// Fields inside a page's modal, where focus can't leave the dialog: X's post
// composer (an aria-modal dialog with its own focus trap, moved by a transform
// and clipping its overflow) and a native <dialog> opened with showModal(),
// which makes the rest of the page inert. Alt opens the Composer there too,
// and the Marks still sit under their words.
if (want("modal")) {
  const host = () => page.evaluate(() => document.querySelector("pebble-island")?.parentElement?.id || "(html)");
  const composerFocused = () =>
    page.evaluate(
      () =>
        document.querySelector("pebble-island")?.shadowRoot?.activeElement?.getAttribute("aria-label") ===
        "Instruction",
    );
  const tapAlt = async () => {
    await page.keyboard.down("Alt");
    await wait(60);
    await page.keyboard.up("Alt");
    await wait(700);
  };
  // The Composer opens, keeps focus, takes typing and gives the Field back on Esc.
  const composerRound = async (label, fieldId) => {
    await tapAlt();
    const focused = await composerFocused();
    const shown = (await island())?.text ?? "(hidden)";
    log(`${label}: Alt →`, shown, focused ? "(Composer focused)" : "(Composer not focused)", "host in:", await host());
    await shot(`modal-${label}-composer`);
    if (!shown.includes("close") || !focused)
      throw new Error(`${label}: Alt should open the Composer and keep focus there`);
    await page.keyboard.type("kinder", { delay: 25 });
    const typed = await page.evaluate(
      () => document.querySelector("pebble-island").shadowRoot.querySelector("textarea")?.value ?? null,
    );
    if (typed !== "kinder") throw new Error(`${label}: typing should land in the Composer, got ${typed}`);
    await page.keyboard.press("Escape");
    await wait(500);
    const back = await page.evaluate(() => document.activeElement?.id);
    log(`${label}: Esc →`, (await island())?.text ?? "(hidden)", "focus on", back);
    if ((await island()) !== null || back !== fieldId)
      throw new Error(`${label}: Esc should close the Composer and give focus back to #${fieldId}`);
  };

  await page.evaluate(() => {
    const layer = document.createElement("div");
    layer.id = "modal-layer";
    layer.innerHTML = `
      <div role="dialog">
        <div id="xmodal" role="dialog" aria-modal="true"
          style="position: fixed; left: 120px; top: 90px; width: 560px; padding: 12px; transform: translateX(0);
                 overflow: hidden; background: #fff; border: 1px solid #ccc; border-radius: 16px;
                 display: flex; flex-direction: column; gap: 12px">
          <button id="xclose">Close</button>
          <div id="xed" contenteditable="true" role="textbox" aria-multiline="true"></div>
        </div>
      </div>`;
    document.body.append(layer);
    // Like X's: focus that lands outside the dialog is sent back to its first button.
    document.addEventListener(
      "focusin",
      (e) => {
        const modal = document.getElementById("xmodal");
        if (modal && !modal.contains(e.target)) modal.querySelector("button").focus();
      },
      true,
    );
  });
  const modalHeight = () => page.evaluate(() => document.getElementById("xmodal").offsetHeight);
  const heightBefore = await modalHeight();
  await page.click("#xed");
  // The host moved in without taking part in the dialog's layout (no extra flex gap).
  const heightWith = await modalHeight();
  log("x-style: host in", await host(), "dialog height", heightBefore, "→", heightWith);
  if (heightWith !== heightBefore) throw new Error("x-style: the Island's host should not change the dialog's layout");
  // A misspelling no other step uses: one dismissed with Esc stays ignored for the session.
  await page.keyboard.type("We seperate them.", { delay: 20 });

  // The Marks: one under "seperate", not shifted by the dialog's transform or cut by its overflow.
  let marks = null;
  for (let t = 0; t < 8000 && !marks?.under; t += 150) {
    await wait(150);
    marks = await page.evaluate(() => {
      const sr = document.querySelector("pebble-island")?.shadowRoot;
      const boxes = [...(sr?.querySelectorAll(".pebble-marks .content > div > .box") ?? [])].map((el) => {
        const b = el.getBoundingClientRect();
        return [b.x, b.bottom].map(Math.round);
      });
      const text = document.getElementById("xed").firstChild;
      const range = document.createRange();
      range.setStart(text, 3);
      range.setEnd(text, 11);
      const w = range.getBoundingClientRect();
      const word = [w.x, w.bottom].map(Math.round);
      const under = boxes.some(([x, bottom]) => Math.abs(x - word[0]) <= 3 && Math.abs(bottom - word[1]) <= 6);
      return { boxes, word, under };
    });
  }
  log("x-style: marks", JSON.stringify(marks?.boxes), "seperate at", JSON.stringify(marks?.word));
  await shot("modal-x-marks");
  if (!marks?.under) throw new Error("x-style: expected a Mark under 'seperate'");

  await page.keyboard.press("End");
  await composerRound("x-style", "xed");

  // A native modal <dialog>: the rest of the page is inert while it's open.
  await page.evaluate(() => {
    document.getElementById("modal-layer").remove();
    const dialog = document.createElement("dialog");
    dialog.id = "native";
    dialog.innerHTML = `<textarea id="nta" rows="3" cols="40"></textarea>`;
    document.body.append(dialog);
    dialog.showModal();
  });
  await page.click("#nta");
  await page.keyboard.type("we will meet tommorow", { delay: 20 });
  await wait(400);
  await composerRound("native-dialog", "nta");
  const stillOpen = await page.evaluate(() => document.getElementById("native").open);
  if (!stillOpen) throw new Error("native-dialog: Esc in the Composer must not close the page's dialog");

  // The dialog goes: back in a plain field, Pebble lives at the page's root again.
  await page.evaluate(() => {
    const dialog = document.getElementById("native");
    dialog.close();
    dialog.remove();
  });
  await page.click("#ta");
  await wait(200);
  log("after the dialogs: host in", await host());
  if ((await host()) !== "(html)") throw new Error("after the dialogs: the Island's host should be back at the root");
}
