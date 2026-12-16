import assert from "node:assert/strict";
import { test } from "node:test";
import { FocusedBoxes } from "../src/focused.js";

test("an app whose focus wasn't seen move is taken at its word", () => {
  const boxes = new FocusedBoxes();
  assert.equal(boxes.allows(10, "/a/1"), true);
});

test("only the box with the keyboard counts once focus is known", () => {
  const boxes = new FocusedBoxes();
  boxes.focused(10, "/composer");
  assert.equal(boxes.allows(10, "/composer"), true);
  // A reply streaming into the log beside it.
  assert.equal(boxes.allows(10, "/log/42"), false);
  // Another app's focus is its own.
  assert.equal(boxes.allows(11, "/log/42"), true);
});

test("focus moving to a button leaves no box counting in that app", () => {
  const boxes = new FocusedBoxes();
  boxes.focused(10, "/composer");
  boxes.focused(10, "/send-button");
  assert.equal(boxes.allows(10, "/composer"), false);
});

test("past its size, the app heard from longest ago is forgotten first", () => {
  const boxes = new FocusedBoxes();
  boxes.focused(1, "/box");
  boxes.focused(2, "/box");
  for (let pid = 3; pid <= 64; pid++) boxes.focused(pid, "/x");
  // App 1 is heard from again, so app 2 is now the oldest.
  boxes.focused(1, "/box");
  boxes.focused(1000, "/y");
  assert.equal(boxes.of(1), "/box");
  assert.equal(boxes.of(2), undefined);
  assert.equal(boxes.allows(2, "/other"), true);
  assert.equal(boxes.allows(1, "/other"), false);
});
