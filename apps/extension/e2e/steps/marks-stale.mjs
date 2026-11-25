import { log, page, wait, want } from "../harness.mjs";

// Steps: stalemarks.
//
// Marks must leave when their text does, however the text went: the page
// clearing the box after Send (no input event), cut, form reset, an editor
// that handles cut or Enter itself, the box being removed or hidden.

const TEXT = "I recieve the letter becuase alot of work.";

/** Marks drawn: none when the layer is hidden (its Field is hidden or scrolled away). */
const count = () =>
  page.evaluate(() => {
    const layer = document.querySelector("pebble-island")?.shadowRoot?.querySelector(".pebble-marks");
    if (!layer || layer.querySelector(".clip").style.display === "none") return 0;
    return layer.querySelectorAll(".content > div").length;
  });

const until = async (ok, ms) => {
  const start = Date.now();
  let n = await count();
  while (!ok(n) && Date.now() - start < ms) {
    await wait(50);
    n = await count();
  }
  return { n, ms: Date.now() - start };
};

/** Each case: how the field is made, then what happens to its text. */
const CASES = {
  "textarea, page clears it after Send": {
    html: `<textarea></textarea>`,
    act: () => page.evaluate(() => (document.querySelector("#stale textarea").value = "")),
  },
  "textarea, page swaps in other text": {
    html: `<textarea></textarea>`,
    act: () => page.evaluate(() => (document.querySelector("#stale textarea").value = "Thanks, all done.")),
  },
  "textarea, Ctrl+A then Ctrl+X": {
    html: `<textarea></textarea>`,
    act: async () => {
      await page.keyboard.press("Control+A");
      await page.keyboard.press("Control+X");
    },
  },
  "textarea, form reset": {
    html: `<form><textarea></textarea></form>`,
    act: () => page.evaluate(() => document.querySelector("#stale form").reset()),
  },
  "textarea, hidden after Send": {
    html: `<textarea></textarea>`,
    act: () => page.evaluate(() => (document.querySelector("#stale textarea").style.display = "none")),
  },
  "textarea, removed after Send": {
    html: `<textarea></textarea>`,
    act: () => page.evaluate(() => document.querySelector("#stale textarea").remove()),
  },
  "rich text, Ctrl+A then Ctrl+X": {
    html: `<div contenteditable="true"></div>`,
    act: async () => {
      await page.keyboard.press("Control+A");
      await page.keyboard.press("Control+X");
    },
  },
  "rich text, editor handles cut itself": {
    html: `<div contenteditable="true"></div>`,
    setup: () =>
      page.evaluate(() => {
        const ce = document.querySelector("#stale [contenteditable]");
        ce.addEventListener("cut", (e) => {
          e.preventDefault();
          ce.innerHTML = "<p><br></p>";
        });
      }),
    act: async () => {
      await page.keyboard.press("Control+A");
      await page.keyboard.press("Control+X");
    },
  },
  "rich text, editor sends on Enter": {
    html: `<div contenteditable="true"></div>`,
    setup: () =>
      page.evaluate(() => {
        const ce = document.querySelector("#stale [contenteditable]");
        ce.addEventListener("keydown", (e) => {
          if (e.key !== "Enter") return;
          e.preventDefault();
          ce.innerHTML = "<p><br></p>";
        });
      }),
    act: () => page.keyboard.press("Enter"),
  },
  "rich text, editor replaces its paragraph": {
    html: `<div contenteditable="true"></div>`,
    act: () =>
      page.evaluate(() => {
        const ce = document.querySelector("#stale [contenteditable]");
        ce.replaceChildren(Object.assign(document.createElement("p"), { textContent: "Thanks, all done." }));
      }),
  },
};

if (want("stalemarks")) {
  const failed = [];
  for (const [name, c] of Object.entries(CASES)) {
    await page.evaluate((html) => {
      document.querySelector("#stale")?.remove();
      const box = document.createElement("div");
      box.id = "stale";
      box.style.cssText = "position:fixed;left:20px;bottom:20px;width:420px;font:16px system-ui;z-index:5";
      box.innerHTML = html;
      document.body.append(box);
      box.querySelector("textarea, [contenteditable]").style.cssText += ";width:400px;min-height:60px;";
    }, c.html);
    await c.setup?.();
    await page.click("#stale textarea, #stale [contenteditable]");
    await page.evaluate((t) => {
      const el = document.querySelector("#stale textarea, #stale [contenteditable]");
      if (el instanceof HTMLTextAreaElement) el.value = t;
      else el.innerHTML = `<p>${t}</p>`;
      el.dispatchEvent(new InputEvent("input", { bubbles: true }));
    }, TEXT);
    const shown = await until((n) => n >= 2, 8000);
    if (shown.n < 2) {
      failed.push(`${name}: no Marks to start with`);
      continue;
    }
    await c.act();
    const gone = await until((n) => n === 0, 2000);
    // And they don't come back with the next check.
    await wait(1000);
    const after = await count();
    const ok = gone.n === 0 && after === 0;
    log(
      `  ${ok ? "ok  " : "FAIL"} ${name}: ${ok ? `gone in ${gone.ms}ms` : `${gone.n} left after 2s, ${after} after 3s`}`,
    );
    if (!ok) failed.push(name);
  }
  await page.evaluate(() => document.querySelector("#stale")?.remove());
  log(`stalemarks: ${failed.length ? `${failed.length} stalled` : "all cleared"}`);
  if (failed.length) throw new Error(`stalemarks: ${failed.join("; ")}`);
}
