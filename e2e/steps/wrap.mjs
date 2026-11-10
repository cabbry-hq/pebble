import { log, page, island, shot, wait, want } from "../harness.mjs";

// Steps: wrap.

// A misspelling at the start of a soft-wrapped second line: the Candidates
// point at the word on line 2, not at the end of line 1 where the wrap is.
if (want("wrap")) {
  const word = "matwd";
  // Rich text both as plain contenteditable and as ProseMirror lays it out (pre-wrap).
  for (const [id, whiteSpace] of [
    ["ce", ""],
    ["ce", "pre-wrap"],
    ["ta", ""],
  ]) {
    const label = `${id}${whiteSpace ? ` (${whiteSpace})` : ""}`;
    await page.evaluate(([id, ws]) => (document.getElementById(id).style.whiteSpace = ws), [id, whiteSpace]);
    // The longest run of filler that still leaves the field on one line, so the
    // next word typed is the first thing on line 2.
    const prefix = await page.evaluate(
      ([id, word]) => {
        const el = document.getElementById(id);
        const isTa = el.nodeName === "TEXTAREA";
        // Whether `text` takes more than one line in the field.
        const wraps = (text) => {
          if (isTa) {
            el.value = text;
            el.style.height = "0px";
            const h = el.scrollHeight;
            el.style.height = "";
            return h > 60;
          }
          el.textContent = text;
          const r = document.createRange();
          r.selectNodeContents(el.firstChild);
          const rects = [...r.getClientRects()].filter((b) => b.width > 0);
          return rects.some((b) => b.top > rects[0].top + 10);
        };
        // Short words, so some prefix fits on line 1 with "matwd" just past its end.
        const words =
          "please check its skills and use the ask helper to see if it is a good fit for us so we can go on with it".split(
            " ",
          );
        let fill = "";
        for (const w of [...words, ...words, ...words]) {
          const next = fill ? `${fill} ${w}` : w;
          if (wraps(next)) break;
          fill = next;
          if (wraps(`${fill} ${word}`)) break;
        }
        if (isTa) el.value = "";
        else el.textContent = "";
        return fill;
      },
      [id, word],
    );
    await page.click(`#${id}`);
    if (id === "ta") await page.fill("#ta", prefix);
    else
      await page.evaluate((t) => {
        const el = document.querySelector("#ce");
        el.textContent = t;
        const r = document.createRange();
        r.setStart(el.firstChild, t.length);
        getSelection().removeAllRanges();
        getSelection().addRange(r);
      }, prefix);
    await page.keyboard.press("End");
    await page.keyboard.type(` ${word}`, { delay: 40 });
    await wait(700);
    // The word's own glyphs: a range over it in rich text, a mirror span in a textarea.
    const at = await page.evaluate(
      ([id, word]) => {
        const el = document.getElementById(id);
        if (el.nodeName !== "TEXTAREA") {
          const t = el.firstChild;
          const i = t.textContent.lastIndexOf(word);
          const r = document.createRange();
          r.setStart(t, i);
          r.setEnd(t, i + word.length);
          const b = r.getClientRects()[0];
          const first = el.getBoundingClientRect();
          return { x: b.left, y: b.top, fieldTop: first.top };
        }
        const cs = getComputedStyle(el);
        const m = document.createElement("div");
        for (const p of ["width", "padding", "border", "font", "boxSizing", "letterSpacing", "wordSpacing"])
          m.style[p] = cs[p];
        Object.assign(m.style, {
          position: "fixed",
          left: "0",
          top: "0",
          whiteSpace: "pre-wrap",
          overflowWrap: "break-word",
        });
        const i = el.value.lastIndexOf(word);
        m.append(el.value.slice(0, i));
        const s = document.createElement("span");
        s.textContent = word;
        m.append(s);
        document.body.append(m);
        const o = m.getBoundingClientRect();
        const b = s.getClientRects()[0];
        const box = el.getBoundingClientRect();
        m.remove();
        return { x: box.left + b.left - o.left, y: box.top + b.top - o.top, fieldTop: box.top };
      },
      [id, word],
    );
    let pill = await island();
    for (let t = 0; t < 4000 && !/\bmated\b/.test(pill?.text ?? ""); t += 150) {
      await wait(150);
      pill = await island();
    }
    await wait(300); // let it finish sliding into place
    pill = await island();
    await shot(`wrap-${id}${whiteSpace ? "-pre" : ""}`);
    log(
      `${label}: word at ${Math.round(at.x)},${Math.round(at.y)} (field top ${Math.round(at.fieldTop)}); pill:`,
      pill,
    );
    if (!/\bmated\b/.test(pill?.text ?? "")) throw new Error(`${label}: expected the Candidates for "${word}"`);
    if (at.y - at.fieldTop < 30) throw new Error(`${label}: setup: "${word}" should start line 2`);
    if (Math.abs(pill.x - at.x) > 40)
      throw new Error(
        `${label}: the pill's left (${pill.x}) should sit within 40px of the word's (${Math.round(at.x)})`,
      );
    // The caret to the field's start (not Esc, which would keep this word
    // dismissed for the next round): the Candidates go, Marks show.
    await page.keyboard.press("Control+Home");
    // Marks hold back the word just typed for 2s; the next input checks it.
    await wait(2100);
    await page.evaluate(
      (id) => document.getElementById(id).dispatchEvent(new InputEvent("input", { bubbles: true })),
      id,
    );
    // Its Mark sits under the word on line 2, and its help opens there too.
    const markAt = () =>
      page.evaluate(() => {
        const sr = document.querySelector("pebble-island")?.shadowRoot;
        return [...(sr?.querySelectorAll(".pebble-marks .content > div > *") ?? [])].map((el) => {
          const b = el.getBoundingClientRect();
          return { x: b.x, y: b.y, w: b.width, h: b.height };
        });
      });
    let mark;
    for (let t = 0; t < 8000 && !mark; t += 150) {
      await wait(150);
      mark = (await markAt()).find((m) => Math.abs(m.x - at.x) < 40 && Math.abs(m.y - at.y) < 20);
    }
    log(`${label}: mark:`, mark ?? (await markAt()));
    if (!mark) throw new Error(`${label}: expected a Mark under "${word}" on line 2`);
    await page.mouse.move(mark.x + mark.w / 2, mark.y + mark.h / 2 - 4);
    let help = await island();
    for (let t = 0; t < 3000 && !/\bmated\b/.test(help?.text ?? ""); t += 150) {
      await wait(150);
      help = await island();
    }
    await wait(300);
    help = await island();
    log(`${label}: mark help:`, help);
    if (!help || Math.abs(help.x - at.x) > 40)
      throw new Error(
        `${label}: the Mark's help (${help?.x}) should sit within 40px of the word (${Math.round(at.x)})`,
      );
    await page.mouse.move(5, 5);
    await wait(900);
    if (id === "ta") await page.fill("#ta", "");
    else
      await page.evaluate(() => {
        const el = document.querySelector("#ce");
        el.textContent = "";
        el.style.whiteSpace = "";
      });
  }
}
