import { execFileSync } from "node:child_process";
import path from "node:path";
import { ROOT, SHOTS } from "./harness.mjs";

// Dialogs that keep focus and presses inside themselves, each built the way a
// common library builds it, for the modal step. Each mounts a field (`field`)
// in a dialog (`dialog`) and returns a teardown in window.__unmount.
//
// The traps are copies of the libraries' mechanisms, not the libraries
// themselves (they aren't dependencies here), except base-ui, which is.

const css = [
  "position: fixed; left: 120px; top: 90px; width: 560px; padding: 12px; background: #fff;",
  "border: 1px solid #ccc; border-radius: 16px; display: flex; flex-direction: column; gap: 12px",
].join(" ");

/** Listeners a fixture adds to the document, removed again by its teardown. */
const listen = `
  const offs = [];
  const on = (target, type, fn, opts) => { target.addEventListener(type, fn, opts); offs.push(() => target.removeEventListener(type, fn, opts)); };
  const mount = (html, extra = () => {}) => {
    const wrap = document.createElement("div");
    wrap.className = "fixture";
    wrap.innerHTML = html;
    document.body.append(wrap);
    const undo = extra(wrap) ?? (() => {});
    window.__unmount = () => { offs.forEach((f) => f()); undo(); wrap.remove(); };
    return wrap;
  };`;

export const FIXTURES = [
  {
    // X's post composer: aria-modal, moved by a transform, clipping its overflow,
    // a flex gap; focus landing outside goes back to its first button.
    name: "x-style",
    field: "xed",
    dialog: "xmodal",
    script: `${listen}
      mount('<div role="dialog"><div id="xmodal" role="dialog" aria-modal="true" style="${css}; transform: translateX(0); overflow: hidden"><button>Close</button><div id="xed" contenteditable="true" role="textbox"></div></div></div>');
      on(document, "focusin", (e) => { const m = document.getElementById("xmodal"); if (m && !m.contains(e.target)) m.querySelector("button").focus(); }, true);`,
  },
  {
    // focus-trap (and Bootstrap 5's FocusTrap): focusin outside is stopped and
    // sent back; a click outside is cancelled before anything else sees it.
    name: "focus-trap",
    field: "fta",
    dialog: "ftmodal",
    script: `${listen}
      mount('<div id="ftmodal" class="modal" role="dialog" aria-modal="true" style="${css}"><textarea id="fta" rows="3"></textarea><button>OK</button></div>');
      const box = () => document.getElementById("ftmodal");
      let last = null;
      on(document, "focusin", (e) => { if (box().contains(e.target)) { last = e.target; return; } e.stopImmediatePropagation(); (last ?? box().querySelector("textarea")).focus(); }, true);
      for (const type of ["mousedown", "pointerdown", "touchstart"]) on(document, type, (e) => { if (!box().contains(e.target)) e.preventDefault(); }, { capture: true, passive: false });
      on(document, "click", (e) => { if (!box().contains(e.target)) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);`,
  },
  {
    // react-focus-lock in a box that says nothing about being a dialog:
    // focus that leaves is brought back a tick later.
    name: "unlabelled",
    field: "uta",
    dialog: "umodal",
    script: `${listen}
      mount('<div id="umodal" style="${css}"><textarea id="uta" rows="3"></textarea><button>Save</button></div>');
      const box = () => document.getElementById("umodal");
      let last = null;
      on(document, "focusin", (e) => { if (box().contains(e.target)) { last = e.target; return; } setTimeout(() => (last ?? box().querySelector("textarea")).focus(), 1); });`,
  },
  {
    // Radix Dialog (shadcn): FocusScope sends focus back on focusin and on a
    // focusout to outside; DismissableLayer closes on a press outside; the
    // body takes no pointer events while it's open.
    name: "radix-style",
    field: "rta",
    dialog: "rmodal",
    script: `${listen}
      mount('<div id="rmodal" role="dialog" style="${css}; pointer-events: auto"><textarea id="rta" rows="3"></textarea><button>Done</button></div>', () => {
        const before = document.body.style.pointerEvents;
        document.body.style.pointerEvents = "none";
        return () => (document.body.style.pointerEvents = before);
      });
      const box = () => document.getElementById("rmodal");
      let last = null;
      on(document, "focusin", (e) => { if (box()?.contains(e.target)) last = e.target; else (last ?? box()?.querySelector("textarea"))?.focus(); });
      on(document, "focusout", (e) => { if (e.relatedTarget && !box()?.contains(e.relatedTarget)) (last ?? box()?.querySelector("textarea"))?.focus(); });
      on(document, "pointerdown", (e) => { if (box() && !box().contains(e.target)) box().remove(); }, true);`,
  },
  {
    // Headless UI v2: everything outside the dialog is made inert, and focus is trapped.
    name: "inert-siblings",
    field: "ita",
    dialog: "imodal",
    script: `${listen}
      mount('<div id="imodal" role="dialog" aria-modal="true" style="${css}"><textarea id="ita" rows="3"></textarea><button>Close</button></div>', (wrap) => {
        const others = [...document.body.children].filter((el) => el !== wrap && !el.inert);
        others.forEach((el) => (el.inert = true));
        return () => others.forEach((el) => (el.inert = false));
      });
      const box = () => document.getElementById("imodal");
      on(document, "focusin", (e) => { if (!box().contains(e.target)) box().querySelector("textarea").focus(); }, true);`,
  },
  {
    // A native modal <dialog>: the browser makes the rest of the page inert.
    name: "native-dialog",
    field: "nta",
    dialog: "ndialog",
    script: `${listen}
      const wrap = mount('<dialog id="ndialog"><textarea id="nta" rows="3" cols="40"></textarea></dialog>');
      wrap.querySelector("dialog").showModal();`,
  },
  {
    // base-ui's modal Dialog, the real library: focus trap, outside press closes.
    name: "base-ui",
    field: "bta",
    dialog: "bpopup",
    bundle: true,
    script: `window.mountBaseUiDialog(); window.__unmount = window.unmountBaseUiDialog;`,
  },
];

/** The base-ui Dialog fixture, bundled for the page (Vite comes with WXT, so its CLI rather than an import). */
export function baseUiBundle() {
  execFileSync(path.join(ROOT, "node_modules/.bin/vite"), ["build", "--config", "e2e/fixtures/vite.config.mjs"], {
    cwd: ROOT,
    stdio: ["ignore", "ignore", "inherit"],
  });
  return path.join(SHOTS, "fixtures/base-ui-dialog.js");
}

/**
 * Parents whose rules count children from the end: what the host can change
 * while it sits beside the Field. The rule's target is #css-last; #css-only is
 * a field that is its parent's only child.
 */
export const CSS_FIXTURE = `
  const wrap = document.createElement("div");
  wrap.id = "css-fixture";
  wrap.style.cssText = "position: fixed; left: 120px; top: 90px; width: 560px; padding: 12px; background: #fff; z-index: 5";
  wrap.innerHTML = '<style>#css-list > :last-child { border-bottom: 0 !important } #css-list > * { border-bottom: 3px solid rgb(200, 0, 0) } #css-solo > textarea:only-child { outline: 3px solid rgb(0, 160, 0) }</style>'
    + '<div id="css-list"><textarea id="css-ta" rows="2"></textarea><p id="css-last">Last item</p></div>'
    + '<div id="css-solo"><textarea id="css-only" rows="2"></textarea></div>';
  document.body.append(wrap);`;
