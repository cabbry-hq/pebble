// Boxes whose page decides which children get drawn, for the quirks-hosts step.
// Each fixture's `script` runs in the page first (defining its components),
// then its `html` goes in a #hosts-fixture wrapper; `field` is the box to click
// (a selector), `inside` the id of the element the host should stay in, if any.

/** A custom element whose shadow root is `html`, opened with `init`; `connected` runs once it's in the page. */
const define = (name, init, html, connected = "") => `
  if (!customElements.get("${name}")) customElements.define("${name}", class extends HTMLElement {
    constructor() { super(); const root = this.attachShadow(${init}); root.innerHTML = ${JSON.stringify(html)}; this._root = root; }
    connectedCallback() { const root = this._root; ${connected} }
  });`;

const frame = "border: 1px solid #ccc; padding: 8px";
const editor = (id, slot = "") =>
  `<div ${slot ? `slot="${slot}" ` : ""}id="${id}" contenteditable="true" role="textbox" style="min-height: 60px"></div>`;

export const HOST_FIXTURES = [
  {
    // Reddit's composer: named slots only, the editor in slot="rte". The host joins that slot.
    name: "named-slots",
    field: "#slotted",
    inside: "named",
    script: define(
      "e2e-composer",
      '{ mode: "open" }',
      `<div style="${frame}"><slot name="rte"></slot><slot name="actions"></slot></div>`,
    ),
    html: `<e2e-composer id="named">${editor("slotted", "rte")}<button slot="actions">Comment</button></e2e-composer>`,
  },
  {
    // The same with a closed shadow root: the slot is read from the editor, so the host still joins it.
    name: "closed-slots",
    field: "#closed-ed",
    inside: "closed",
    script: define(
      "e2e-closed",
      '{ mode: "closed" }',
      `<div style="${frame}"><slot name="rte"></slot><slot name="actions"></slot></div>`,
    ),
    html: `<e2e-closed id="closed">${editor("closed-ed", "rte")}<button slot="actions">Comment</button></e2e-closed>`,
  },
  {
    // Slots assigned by hand (slot.assign()): a slot attribute does nothing, so the host moves a level out.
    name: "manual-slots",
    field: "#manual-ed",
    inside: null,
    script: define(
      "e2e-manual",
      '{ mode: "open", slotAssignment: "manual" }',
      `<div style="${frame}"><slot></slot></div>`,
      `root.querySelector("slot").assign(this.querySelector("[contenteditable]"));`,
    ),
    html: `<e2e-manual id="manual">${editor("manual-ed")}</e2e-manual>`,
  },
  {
    // A component that throws out anything else put in its editor's slot (on slotchange).
    name: "slot-guard",
    field: "#guard-ed",
    inside: null,
    script: define(
      "e2e-guard",
      '{ mode: "open" }',
      `<div style="${frame}"><slot name="rte"></slot></div>`,
      `const slot = root.querySelector("slot");
       slot.addEventListener("slotchange", () => slot.assignedElements().forEach((el) => { if (!el.isContentEditable) el.remove(); }));`,
    ),
    html: `<e2e-guard id="guard">${editor("guard-ed", "rte")}</e2e-guard>`,
  },
  {
    // A parent that re-renders its children while the Island shows (a framework
    // reconciling, morphing, or replaceChildren): anything it didn't render goes.
    name: "re-render",
    field: "#rr-ta",
    inside: null,
    script: `
      window.__rr?.disconnect();
      window.__rr = new MutationObserver(() => {
        const box = document.getElementById("rr");
        for (const el of [...(box?.children ?? [])]) if (el.id !== "rr-ta") setTimeout(() => el.remove(), 50);
      });
      window.__rr.observe(document.body, { childList: true, subtree: true });`,
    html: `<div id="rr"><textarea id="rr-ta" rows="3" cols="50"></textarea></div>`,
    cleanup: `window.__rr?.disconnect(); window.__rr = null;`,
  },
  {
    // A box inside a component's own shadow root (no slots): the host goes in that root.
    name: "shadow-editor",
    field: "e2e-editor",
    inside: null,
    script: define("e2e-editor", '{ mode: "open" }', `<textarea rows="3" cols="50"></textarea>`),
    html: `<e2e-editor id="own"></e2e-editor>`,
  },
];

/**
 * A page that removes Pebble's host wherever it appears, so the Island can't
 * be shown anywhere: Pebble must give the keys back to the page.
 */
export const HOSTILE = {
  field: "#hostile-ta",
  script: `
    window.__hostile?.disconnect();
    window.__hostile = new MutationObserver(() => document.querySelectorAll("pebble-island").forEach((el) => el.remove()));
    window.__hostile.observe(document.documentElement, { childList: true, subtree: true });
    window.__keys = [];
    window.addEventListener("keydown", (e) => window.__keys.push(e.key + (e.defaultPrevented ? ":taken" : "")));`,
  html: `<textarea id="hostile-ta" rows="3" cols="50"></textarea>`,
  cleanup: `window.__hostile?.disconnect(); window.__hostile = null;`,
};
