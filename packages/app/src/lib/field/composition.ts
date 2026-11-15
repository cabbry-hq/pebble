// An IME composition the writer has open (Japanese, Chinese, Korean input):
// a write landing now would go into the middle of it. Writes wait for it to
// end, then go ahead only if what they write over is still there.

let open = false;
let waiting: (() => void)[] = [];
let watching = false;

function watch() {
  if (watching) return;
  watching = true;
  document.addEventListener("compositionstart", () => (open = true), true);
  document.addEventListener(
    "compositionend",
    () => {
      open = false;
      const run = waiting;
      waiting = [];
      // After the editor has taken the composed text in.
      setTimeout(() => run.forEach((fn) => fn()), 0);
    },
    true,
  );
}

/** Start following compositions (a Field calls this once it exists). */
export function followCompositions() {
  watch();
}

/**
 * Run `write` now, or once the open composition ends, if `stillValid()`
 * holds then. True when it ran now.
 */
export function writeWhenComposed(write: () => void, stillValid: () => boolean): boolean {
  watch();
  if (!open) {
    write();
    return true;
  }
  waiting.push(() => {
    if (stillValid()) write();
  });
  return false;
}
