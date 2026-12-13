import { log, page, shot, wait, want } from "../harness.mjs";

// Steps: quirks-hosts.

// Boxes whose page decides which children get drawn. While the Island shows,
// Pebble's host sits beside the Field; in each box below a host put there
// naively is never drawn, and the Island with it, while Pebble still takes
// Alt for it (Reddit's comment box did exactly this). In each: the pill for
// a typo is drawn, and Alt opens a Composer that is drawn and has focus.
const FIXTURES = [
  {
    // Reddit's composer: a web component whose shadow root has named slots
    // only; the editor is light DOM in slot="rte". The host joins that slot.
    name: "named-slots",
    field: "slotted",
    inside: "e2e-composer",
    html: `<e2e-composer id="named"><div slot="rte" id="slotted" contenteditable="true" role="textbox" style="min-height: 60px"></div><button slot="actions">Comment</button></e2e-composer>`,
    script: () => {
      if (customElements.get("e2e-composer")) return;
      customElements.define(
        "e2e-composer",
        class extends HTMLElement {
          constructor() {
            super();
            this.attachShadow({ mode: "open" }).innerHTML =
              '<div style="border: 1px solid #ccc; padding: 8px"><slot name="rte"></slot><slot name="actions"></slot></div>';
          }
        },
      );
    },
  },
  {
    // A component that assigns its slot by hand (slot.assign()), so a slot
    // attribute does nothing: the host can't join the editor there, and
    // moves a level out, beside the component.
    name: "manual-slots",
    field: "manual-ed",
    inside: null,
    html: `<e2e-manual id="manual"><div id="manual-ed" contenteditable="true" role="textbox" style="min-height: 60px"></div></e2e-manual>`,
    script: () => {
      if (customElements.get("e2e-manual")) return;
      customElements.define(
        "e2e-manual",
        class extends HTMLElement {
          constructor() {
            super();
            this.attachShadow({ mode: "open", slotAssignment: "manual" }).innerHTML =
              '<div style="border: 1px solid #ccc; padding: 8px"><slot></slot></div>';
          }
          connectedCallback() {
            this.shadowRoot.querySelector("slot").assign(this.querySelector("[contenteditable]"));
          }
        },
      );
    },
  },
  {
    // A box inside a component's own shadow root (no slots): the host goes in that root.
    name: "shadow-editor",
    field: null,
    inside: null,
    html: `<e2e-editor id="own"></e2e-editor>`,
    script: () => {
      if (customElements.get("e2e-editor")) return;
      customElements.define(
        "e2e-editor",
        class extends HTMLElement {
          constructor() {
            super();
            this.attachShadow({ mode: "open" }).innerHTML = '<textarea rows="3" cols="50"></textarea>';
          }
        },
      );
    },
  },
];

if (want("quirks-hosts")) {
  const until = async (fn, ms = 6000) => {
    for (let t = 0; t < ms; t += 100) {
      if (await fn()) return true;
      await wait(100);
    }
    return false;
  };
  /** Where the host is (in a component's shadow root, maybe), and whether the page draws it and the Island. */
  const state = () =>
    page.evaluate(() => {
      const host =
        document.querySelector("pebble-island") ??
        document.querySelector("e2e-editor")?.shadowRoot?.querySelector("pebble-island");
      const p = host?.parentNode;
      const isle = host?.shadowRoot?.querySelector(".island");
      const r = isle?.getBoundingClientRect();
      return {
        parent: !p
          ? "(gone)"
          : p === document.documentElement
            ? "(root)"
            : p instanceof ShadowRoot
              ? `${p.host.id} shadow root`
              : p.id || p.nodeName.toLowerCase(),
        slot: host?.slot ?? "",
        hostDrawn: !!host?.checkVisibility(),
        islandDrawn: !!r && r.width > 0 && r.height > 0,
        text: isle?.innerText ?? "",
        composerFocused: host?.shadowRoot?.activeElement?.getAttribute("aria-label") === "Instruction",
      };
    });

  for (const f of FIXTURES) {
    await page.evaluate(f.script);
    await page.evaluate((html) => {
      const wrap = document.createElement("div");
      wrap.id = "hosts-fixture";
      wrap.innerHTML = html;
      document.body.append(wrap);
    }, f.html);
    if (f.field) await page.click(`#${f.field}`);
    else await page.click("e2e-editor");
    await page.keyboard.type("We recieve", { delay: 20 });
    await until(async () => (await state()).text.includes("receive"));
    const { text: _, ...pill } = await state();
    log(`${f.name}: pill, host in ${pill.parent}${pill.slot ? ` slot=${pill.slot}` : ""}:`, JSON.stringify(pill));
    if (!pill.hostDrawn || !pill.islandDrawn) throw new Error(`${f.name}: the page should draw the pill`);
    if (f.inside && pill.parent !== f.inside && pill.parent !== "named")
      throw new Error(`${f.name}: the host should stay inside ${f.inside}, got ${pill.parent}`);

    // Alt: the Composer opens, drawn, with focus.
    await page.keyboard.press("End");
    await page.keyboard.type(" the letter.", { delay: 15 });
    await wait(300);
    await page.keyboard.down("Alt");
    await wait(60);
    await page.keyboard.up("Alt");
    await wait(700);
    const { text: __, ...alt } = await state();
    log(`${f.name}: Alt →`, JSON.stringify(alt));
    await shot(`hosts-${f.name}`);
    if (!alt.composerFocused || !alt.islandDrawn)
      throw new Error(`${f.name}: Alt should open a Composer the page draws`);

    await page.keyboard.press("Escape");
    await wait(400);
    await page.evaluate(() => document.getElementById("hosts-fixture")?.remove());
    await page.click("#ta");
    await until(async () => (await state()).parent === "(root)", 2000);
    await page.fill("#ta", "");
  }
}
