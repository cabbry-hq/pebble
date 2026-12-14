import { log, wait, want } from "../harness.mjs";
import { expect, sitePage } from "../site.mjs";

// Steps: quirks-shadow, shadow-clip.

// Two boxes in one component's shadow root. Focus going from one to the other
// tells the document nothing (focusin is retargeted to the component, which
// had focus already), yet the second box must get Candidates, Marks (none left
// on the first) and Alt.
//
// Pebble can't see into a closed shadow root at all (its boxes aren't Fields),
// so there the same pair must be left alone: no Island, no Marks, and Alt and
// typing are the page's.
if (want("quirks-shadow")) {
  const pair = (mode) => `
    <script>
      customElements.define("e2e-pair", class extends HTMLElement {
        constructor() {
          super();
          const root = this.attachShadow({ mode: "${mode}" });
          root.innerHTML = '<style>input, textarea { display: block; width: 480px; margin: 0 0 16px; font: 16px/1.5 system-ui; padding: 8px; }</style>' +
            '<input id="one" type="text"><textarea id="two" rows="4"></textarea>';
          window.__pair = root;
        }
      });
      window.__keys = [];
      window.addEventListener("keydown", (e) => window.__keys.push(e.key + (e.defaultPrevented ? ":taken" : "")));
    </script>
    <e2e-pair id="pair"></e2e-pair>`;
  for (const mode of ["open", "closed"]) {
    const open = mode === "open";
    const site = await sitePage(`https://shadow-${mode}.pebble.test/`, pair(mode), `shadow-${mode}`);
    const { page } = site;
    const box = (id) =>
      page.evaluate((id) => {
        const r = window.__pair.getElementById(id).getBoundingClientRect();
        return { top: r.top, bottom: r.bottom };
      }, id);
    const focusBox = (id) => page.evaluate((id) => window.__pair.getElementById(id).focus(), id);
    // Pebble's host joins the boxes' shadow root while it shows (see host.ts).
    const where = () =>
      page.evaluate(() => {
        const sr = (document.querySelector("pebble-island") ?? window.__pair.querySelector("pebble-island"))
          ?.shadowRoot;
        const shown = [...(sr?.querySelectorAll(".island") ?? [])].find(
          (el) => Number(getComputedStyle(el).opacity) > 0,
        );
        return {
          island: shown ? shown.innerText.replace(/\s+/g, " ").trim() : null,
          marks: [...(sr?.querySelectorAll(".pebble-marks .content > div") ?? [])].map((el) => {
            const b = el.firstElementChild?.getBoundingClientRect();
            return { kind: el.className.split(" ")[0], x: b?.x ?? 0, y: b?.y ?? 0 };
          }),
          composer: sr?.activeElement?.getAttribute("aria-label") === "Instruction",
        };
      });
    const marks = async () => (await where()).marks;
    const island = async () => (await where()).island;

    await focusBox("one");
    await page.keyboard.type("We recieve teh", { delay: 15 });
    await page.keyboard.press("Escape");
    const first = await site.until(async () => (await marks()).length > 0, 5000);
    log(`shadow-${mode}: Marks in the first box:`, !!first);
    if (!open) {
      await focusBox("two");
      await page.keyboard.type("They recieve teh letter.", { delay: 15 });
      await wait(2500);
      await page.evaluate(() => (window.__keys = []));
      await page.keyboard.down("Alt");
      await wait(60);
      await page.keyboard.up("Alt");
      await wait(500);
      const now = await where();
      const heard = await page.evaluate(() => window.__keys);
      const text = await page.evaluate(() => window.__pair.getElementById("two").value);
      log(`shadow-${mode}: left alone:`, JSON.stringify({ ...now, heard, text }));
      expect(
        !first && !now.marks.length && !now.island,
        `shadow-${mode}`,
        "Pebble should show nothing in a closed root",
      );
      expect(
        heard.includes("Alt") && text === "They recieve teh letter.",
        `shadow-${mode}`,
        "Alt and typing should be the page's",
      );
      await site.close();
      continue;
    }

    // Into the second box, in the same root.
    await focusBox("two");
    await page.keyboard.type("They recieve", { delay: 15 });
    const pill = await site.until(async () => (await island())?.includes("receive"), 4000);
    log(`shadow-${mode}: pill in the second box:`, JSON.stringify(await island()));
    expect(!!pill, `shadow-${mode}`, "typing in the second box should offer Candidates");
    await page.keyboard.press("Escape");
    await wait(200);
    await page.keyboard.type(" teh letter.", { delay: 15 });
    const two = await box("two");
    const onSecond = await site.until(async () => {
      const m = await marks();
      return m.length === 2 && m.every((x) => x.y >= two.top && x.y <= two.bottom) && m;
    }, 6000);
    log(`shadow-${mode}: Marks:`, JSON.stringify(await marks()), "second box", JSON.stringify(two));
    expect(!!onSecond, `shadow-${mode}`, "the second box's two typos should get Marks, and none stay on the first");

    // Alt: the Composer opens for the second box.
    await page.keyboard.down("Alt");
    await wait(60);
    await page.keyboard.up("Alt");
    const composer = await site.until(async () => (await where()).composer, 2000);
    log(`shadow-${mode}: Alt opens the Composer:`, !!composer);
    expect(!!composer, `shadow-${mode}`, "Alt in the second box should open the Composer");
    await page.keyboard.press("Escape");
    await wait(200);
    await site.close();
  }
}

// Marks stay inside the scrolling boxes around a Field even across a shadow
// root: a box in a component's shadow root inside the page's scrolling panel,
// and a box slotted into a component whose own shadow root scrolls. Each page
// says where its box and its scrolling panel are (window.__find).
if (want("shadow-clip")) {
  const cases = [
    {
      name: "in a shadow root",
      html: `<script>
        customElements.define("e2e-inner", class extends HTMLElement {
          constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = '<textarea id="box" style="display:block;width:480px;height:400px;font:16px/1.5 system-ui"></textarea>'; }
        });
        window.__find = () => ({
          box: document.getElementById("comp").shadowRoot.getElementById("box"),
          panel: document.getElementById("panel"),
        });
      </script>
      <div id="panel" style="height:120px;overflow:auto;border:1px solid #ccc"><e2e-inner id="comp"></e2e-inner></div>`,
    },
    {
      name: "slotted",
      html: `<script>
        customElements.define("e2e-scroller", class extends HTMLElement {
          constructor() { super(); this.attachShadow({ mode: "open" }).innerHTML = '<div id="panel" style="height:120px;overflow:auto;border:1px solid #ccc"><slot></slot></div>'; }
        });
        window.__find = () => ({
          box: document.getElementById("box"),
          panel: document.getElementById("comp").shadowRoot.getElementById("panel"),
        });
      </script>
      <e2e-scroller id="comp"><textarea id="box" style="display:block;width:480px;height:400px;font:16px/1.5 system-ui"></textarea></e2e-scroller>`,
    },
  ];
  for (const c of cases) {
    const site = await sitePage("https://shadow-clip.pebble.test/", c.html, `shadow-clip ${c.name}`);
    const { page } = site;
    await page.evaluate(() => window.__find().box.focus());
    // Typos on every line, so some sit below the panel's edge.
    for (let i = 0; i < 12; i++) await page.keyboard.type("We recieve teh letter today.\n", { delay: 2 });
    await page.keyboard.press("Control+Home");
    await page.evaluate(() => (window.__find().panel.scrollTop = 0));
    const look = () =>
      page.evaluate(() => {
        const { box: field, panel } = window.__find();
        const host = document.querySelector("pebble-island") ?? field.getRootNode().querySelector?.("pebble-island");
        const clip = host?.shadowRoot?.querySelector(".pebble-marks .clip");
        const marks = host?.shadowRoot?.querySelectorAll(".pebble-marks .content > div").length ?? 0;
        const r = clip?.getBoundingClientRect();
        const p = panel.getBoundingClientRect();
        const first = host?.shadowRoot?.querySelector(".pebble-marks .content > div")?.firstElementChild;
        return {
          marks,
          clipBottom: Math.round(r?.bottom ?? 0),
          panelBottom: Math.round(p.bottom),
          firstY: Math.round(first?.getBoundingClientRect().y ?? 0),
        };
      });
    const now = await site.until(async () => {
      const l = await look();
      return l.marks > 4 && l;
    }, 6000);
    log(`shadow-clip ${c.name}:`, JSON.stringify(now || (await look())));
    expect(!!now, `shadow-clip ${c.name}`, "the Field should get Marks");
    expect(
      now.clipBottom <= now.panelBottom,
      `shadow-clip ${c.name}`,
      "Marks should be clipped to the scrolling panel around the Field",
    );
    // The panel scrolls: the Marks go with the text.
    await page.evaluate(() => (window.__find().panel.scrollTop = 60));
    const moved = await site.until(async () => {
      const l = await look();
      return Math.abs(now.firstY - 60 - l.firstY) <= 2 && l;
    }, 2000);
    log(`shadow-clip ${c.name}: scrolled 60px:`, JSON.stringify(moved || (await look())));
    expect(!!moved, `shadow-clip ${c.name}`, "the Marks should move with the panel's scroll");
    await site.close();
  }
}
