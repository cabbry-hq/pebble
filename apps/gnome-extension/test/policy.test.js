// The extension's key rules against the cases apps/desktop/src-tauri/src/keys.rs
// and compose.rs test, so the GNOME port and the Rust stay in step.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COMPOSE_AT_MOST_MS,
  COMPOSING,
  ESCAPE,
  Keys,
  NONE,
  OFFERING,
  PICKING,
  REWRITES,
  SELECTED,
  islandKey,
} from "../src/policy.js";
import { points, utf16 } from "../src/text.js";

const key = (name, more = {}) => ({
  code: 23,
  down: true,
  name,
  text: "",
  shift: false,
  chord: false,
  alone: true,
  chargeHeld: false,
  repeat: false,
  ...more,
});
const letter = (text, code = 30) => key("other", { text, code });
const keys = (now = () => 0) => {
  const heard = { kept: [], charge: [] };
  const k = new Keys({ onKept: (x) => heard.kept.push(x), onCharge: (x) => heard.charge.push(x), now });
  return { k, heard };
};

test("Enter takes the selected first Candidate", () => {
  assert.deepEqual(islandKey(key("enter"), SELECTED, 3), { key: "enter" });
  assert.equal(islandKey(key("enter"), OFFERING, 3), null);
  // Shift+Enter is a new line, whatever is selected.
  assert.equal(islandKey(key("enter", { shift: true }), SELECTED, 3), null);
});

test("Selected keeps what Offering keeps and no more", () => {
  assert.deepEqual(islandKey(key("tab"), SELECTED, 3), { key: "tab", shift: false });
  assert.deepEqual(islandKey(key("esc"), SELECTED, 3), { key: "esc" });
  // Digits, Space and the arrows still type until Pick Mode starts.
  assert.equal(islandKey(key("digit", { digit: 1, text: "1" }), SELECTED, 3), null);
  assert.equal(islandKey(key("space", { text: " " }), SELECTED, 3), null);
  assert.equal(islandKey(key("left"), SELECTED, 3), null);
  assert.equal(islandKey(letter("x"), SELECTED, 3), null);
});

test("digits pick only up to the Candidates shown, and shortcuts are the app's", () => {
  assert.deepEqual(islandKey(key("digit", { digit: 2 }), PICKING, 3), { key: "digit", digit: 2 });
  assert.equal(islandKey(key("digit", { digit: 4 }), PICKING, 3), null);
  assert.equal(islandKey(key("tab", { chord: true }), OFFERING, 3), null);
});

test("a kept key's release is kept too, and a key that reaches the app drops the level", () => {
  const { k, heard } = keys();
  k.raise(OFFERING, 3);
  assert.equal(k.decide(key("tab")), true);
  assert.equal(k.level, PICKING);
  assert.equal(k.decide(key("tab", { down: false })), true);
  assert.equal(k.decide(letter("a")), false);
  assert.equal(k.level, NONE);
  assert.deepEqual(heard.kept, [{ key: "tab", shift: false }]);
  // A read finding the box unchanged restores the level as the kept Tab left it.
  k.sameField();
  assert.equal(k.level, PICKING);
});

test("typing over Rewrites opens the Composer, which keeps the typing until it has the keyboard", () => {
  const { k, heard } = keys();
  k.raise(REWRITES, 3);
  assert.equal(k.decide(letter("h")), true);
  assert.deepEqual(heard.kept, [{ key: "text", text: "h" }]);
  assert.equal(k.level, COMPOSING);
  for (const c of ["o", "r", "x"]) assert.equal(k.decide(letter(c)), true);
  assert.equal(k.decide(key("backspace")), true);
  assert.equal(k.decide(letter(" ")), true);
  assert.equal(k.decide(key("enter")), true);
  // A shortcut is the app's.
  assert.equal(k.decide({ ...letter("v"), chord: true }), false);
  assert.equal(k.finishCompose(), "or ");
  assert.equal(k.level, NONE);
  assert.equal(k.decide(letter("t")), false);
});

test("a Composer that never opens gives the keys back", () => {
  let now = 0;
  const { k } = keys(() => now);
  k.startCompose();
  assert.equal(k.decide(letter("a")), true);
  now = COMPOSE_AT_MOST_MS + 1;
  assert.equal(k.decide(letter("b")), false);
  assert.equal(k.level, NONE);
});

test("a Composer started after one that never opened starts afresh", () => {
  let now = 0;
  const { k } = keys(() => now);
  k.startCompose();
  k.decide(letter("o"));
  // It never opened (focus moved on), and nothing finished it.
  now = COMPOSE_AT_MOST_MS + 1;
  k.startCompose();
  assert.equal(k.decide(letter("n")), true);
  assert.equal(k.finishCompose(), "n");
});

test("a level the app sets while a Composer opens doesn't end the keeping", () => {
  const { k } = keys();
  k.startCompose();
  for (const level of [OFFERING, SELECTED, PICKING, REWRITES, ESCAPE, NONE]) {
    k.raise(level, 3);
    assert.equal(k.level, COMPOSING);
    assert.equal(k.decide(letter("a")), true);
  }
  k.finishCompose();
  assert.equal(k.level, NONE);
});

test("a lost release of the Charge key calls the Charge off", () => {
  const { k, heard } = keys();
  k.setCharge([64], true);
  k.decide(key("modifier", { code: 64 }));
  // The next key says Alt is up: the app hears the Charge end, so its own wait doesn't start a Rewrite.
  k.decide(letter("a"));
  assert.deepEqual(heard.charge, ["down", "cancel"]);
});

test("a kept key's auto-repeat is kept too, up to its release", () => {
  const { k } = keys();
  k.raise(PICKING, 3);
  assert.equal(k.decide(key("enter")), true);
  assert.equal(k.level, NONE);
  assert.equal(k.decide(key("enter", { repeat: true })), true);
  assert.equal(k.decide(key("enter", { down: false })), true);
  // Pressed again afresh, at level none, it's the app's.
  assert.equal(k.decide(key("enter")), false);
  assert.equal(k.decide(key("enter", { down: false })), false);
});

test("a kept press whose release went unseen doesn't keep the key's next release", () => {
  const { k } = keys();
  k.raise(PICKING, 3);
  assert.equal(k.decide(key("enter")), true);
  // Its release went elsewhere. The next press, at level none, is the app's, and so is its release.
  assert.equal(k.decide(key("enter")), false);
  assert.equal(k.decide(key("enter", { down: false })), false);
  // With no box to work in, extension.js still hands it a kept press's repeats and release.
  k.raise(PICKING, 3);
  k.decide(key("enter"));
  assert.equal(k.finishKept(key("enter", { repeat: true })), true);
  assert.equal(k.finishKept(key("enter", { down: false })), true);
  assert.equal(k.finishKept(key("enter", { down: false })), false);
});

test("with no box, a fresh press of a key whose kept release went unseen is the app's, release and all", () => {
  const { k } = keys();
  k.raise(PICKING, 3);
  assert.equal(k.decide(key("enter")), true);
  // Its release went elsewhere; now in a browser or a terminal, it's pressed again.
  assert.equal(k.finishKept(key("enter")), false);
  // Kept, the release would leave the app repeating the key.
  assert.equal(k.finishKept(key("enter", { down: false })), false);
});

test("the Charge key alone Charges; with anything else, or elsewhere, it doesn't", () => {
  const { k, heard } = keys();
  const alt = (down, more = {}) => key("modifier", { code: 64, down, chargeHeld: !down, ...more });
  k.setCharge([64, 108], true);
  assert.equal(k.decide(alt(true)), false);
  assert.equal(k.decide(alt(false)), false);
  assert.deepEqual(heard.charge, ["down", "up"]);
  // Alt then a letter: called off.
  k.decide(alt(true));
  k.decide({ ...letter("x", 53), chord: true, chargeHeld: true });
  k.decide(alt(false));
  assert.deepEqual(heard.charge, ["down", "up", "down", "cancel"]);
  // Shift held first: not alone.
  k.decide(alt(true, { alone: false }));
  k.decide(alt(false));
  // Not in a box a Charge works in.
  k.setChargeable(false);
  k.decide(alt(true));
  k.decide(alt(false));
  assert.deepEqual(heard.charge, ["down", "up", "down", "cancel"]);
});

test("a lost release of the Charge key doesn't spoil the next Charge", () => {
  const { k, heard } = keys();
  k.setCharge([64], true);
  k.decide(key("modifier", { code: 64 }));
  // The release went elsewhere; the next key says Alt is up, so the hold is forgotten.
  k.decide(letter("a"));
  k.decide(key("modifier", { code: 64 }));
  k.decide(key("modifier", { code: 64, down: false }));
  assert.deepEqual(heard.charge, ["down", "cancel", "down", "up"]);
});

test("offsets convert between code points and UTF-16 units", () => {
  const text = " caf xé😀z";
  assert.equal(utf16(text, 9), 10);
  assert.equal(points(text, 10), 9);
  assert.equal(utf16(text, 0), 0);
});

test("stays out of browsers, terminals and code editors by any of their names", async () => {
  const { stayOut } = await import("../src/stay-out.js");
  assert.equal(stayOut(["google-chrome", null, "Google-chrome"]), "a browser");
  assert.equal(stayOut([null, "org.mozilla.firefox", "firefox"]), "a browser");
  assert.equal(stayOut(["firefox_firefox.desktop"]), "a browser");
  assert.equal(stayOut(["org.gnome.Ptyxis"]), "a terminal");
  assert.equal(stayOut(["jetbrains-idea"]), "a code editor");
  assert.equal(stayOut(["org.gnome.TextEditor", null, "gnome-text-editor"]), null);
});
