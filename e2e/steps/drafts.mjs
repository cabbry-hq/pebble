import path from "node:path";
import { ctx, sw, extId, log, SHOTS, wait, want } from "../harness.mjs";

// Steps: stylename, snippetname.
// A field saved after a pause in typing shows exactly what was typed on every
// frame: never the older stored value between the save and storage reporting
// it back (it used to, for a frame or more, and ate keys typed in that gap).

/** A busy machine, where storage takes longer to report back and the gap would show. */
const slow = async (p) => (await ctx.newCDPSession(p)).send("Emulation.setCPUThrottlingRate", { rate: 4 });

/**
 * Types each burst into `field`, pausing past the save's debounce after each,
 * and returns every value the field showed (each frame, each DOM change), with
 * the text of `alsoSel` beside it.
 */
async function typeInBursts(p, field, bursts, alsoSel) {
  const sel = await field.evaluate((el) => {
    el.dataset.watch = "";
    return "[data-watch]";
  });
  await p.evaluate(
    ([sel, alsoSel]) => {
      const el = document.querySelector(sel);
      const also = () => (alsoSel ? document.querySelector(alsoSel)?.textContent : undefined);
      const seen = (window.__seen = []);
      const note = () => {
        const last = seen[seen.length - 1];
        const now = { value: el.value, also: also() };
        if (!last || last.value !== now.value || last.also !== now.also) seen.push(now);
      };
      el.addEventListener("input", note);
      new MutationObserver(note).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      });
      const frame = () => {
        note();
        if (window.__seen === seen) requestAnimationFrame(frame);
      };
      frame();
    },
    [sel, alsoSel],
  );
  for (const burst of bursts) {
    await field.pressSequentially(burst, { delay: 30 });
    await wait(450);
  }
  await wait(400);
  return p.evaluate(() => {
    const seen = window.__seen;
    window.__seen = null;
    return seen;
  });
}

/** Values shorter than the one before: the field showed an older name while only typing on. */
const wentBack = (seen) => seen.map((s) => s.value).filter((v, i, all) => i > 0 && v.length < all[i - 1].length);

if (want("stylename")) {
  // Renaming a Style in place: the field shows exactly what was typed, every
  // frame, through the debounced save; the chip follows; the name is kept.
  await sw.evaluate(() =>
    chrome.storage.local.set({
      styles: [
        { id: "default", name: "Default", prompt: "Fix grammar" },
        { id: "tw", name: "Twitter", prompt: "Short" },
      ],
      defaultStyleId: "default",
      license: { paid: true, source: "test" },
    }),
  );
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options.html#/styles`);
  await slow(opts);
  await opts.waitForSelector("[aria-label='Style name']");
  await opts.click("[aria-label='Your Styles'] >> text=Twitter");
  await opts.waitForFunction(() => document.querySelector("[aria-label='Style name']")?.value === "Twitter");
  // The card, light and dark, for a look at the title.
  const card = opts.locator("#style-editor");
  for (const theme of ["light", "dark"]) {
    await sw.evaluate((t) => chrome.storage.local.set({ theme: t }), theme);
    await wait(300);
    await card.screenshot({ path: path.join(SHOTS, `63-style-card-${theme}.png`) });
  }
  await sw.evaluate(() => chrome.storage.local.set({ theme: "light" }));
  await wait(300);
  // The pencil after the name says it's editable; a click on it lands in the field, caret at the end.
  const pencil = await opts.evaluate(() => {
    const icon = document.querySelector("#style-editor .tabler-icon-pencil").getBoundingClientRect();
    const field = document.querySelector("[aria-label='Style name']");
    const range = document.createRange();
    const copy = field.parentElement.querySelector("[aria-hidden] span");
    range.selectNodeContents(copy);
    return {
      x: icon.x + icon.width / 2,
      y: icon.y + icon.height / 2,
      gap: Math.round(icon.x - range.getBoundingClientRect().right),
    };
  });
  await opts.mouse.click(pencil.x, pencil.y);
  const caret = await opts.evaluate(() => {
    const f = document.activeElement;
    return { label: f?.getAttribute("aria-label"), at: f?.selectionStart, length: f?.value.length };
  });
  log("stylename pencil:", JSON.stringify({ gap: pencil.gap, ...caret }));
  if (pencil.gap < 0 || pencil.gap > 10)
    throw new Error(`stylename: the pencil should sit right after the name (${pencil.gap}px)`);
  if (caret.label !== "Style name" || caret.at !== caret.length)
    throw new Error("stylename: clicking the pencil should put the caret at the end of the name");
  await wait(250);
  if (
    (await opts.evaluate(
      () => getComputedStyle(document.querySelector("#style-editor .tabler-icon-pencil").parentElement).opacity,
    )) !== "0"
  )
    throw new Error("stylename: the pencil should fade while you type");
  const field = opts.locator("[aria-label='Style name']");
  await field.press("End");
  const seen = await typeInBursts(opts, field, [" X", " is", " fun"], "[aria-label='Your Styles'] [aria-pressed=true]");
  log("stylename field:", seen.map((s) => s.value).join(" | "));
  log("stylename chip:", [...new Set(seen.map((s) => s.also))].join(" | "));
  const stored = await sw.evaluate(async () => (await chrome.storage.local.get("styles")).styles[1].name);
  log("stylename stored:", stored);
  const back = wentBack(seen);
  if (back.length) throw new Error(`stylename: the field went back to an older name (${back.join(", ")})`);
  if (stored !== "Twitter X is fun") throw new Error(`stylename: saved ${stored}`);
  if (seen[seen.length - 1].also !== "Twitter X is fun") throw new Error("stylename: the chip should show the name");
  // Leaving mid-pause still saves.
  await field.pressSequentially("!", { delay: 10 });
  await opts.click("[aria-label='Your Styles'] >> text=Default");
  await wait(300);
  const flushed = await sw.evaluate(async () => (await chrome.storage.local.get("styles")).styles[1].name);
  log("stylename after switching mid-pause:", flushed);
  if (flushed !== "Twitter X is fun!") throw new Error("stylename: switching Style should save the pending name");
  await opts.close();
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: false } }));
}

if (want("snippetname")) {
  // A Snippet's name: the same, and leaving the page mid-pause still saves it.
  await sw.evaluate(() =>
    chrome.storage.local.set({
      snippets: [{ id: "a", trigger: "addr", text: "221B Baker Street" }],
      license: { paid: true, source: "test" },
    }),
  );
  const opts = await ctx.newPage();
  await opts.goto(`chrome-extension://${extId}/options.html#/snippets`);
  await slow(opts);
  const field = opts.locator("[aria-label='Name']");
  await field.waitFor();
  await field.press("End");
  const seen = await typeInBursts(opts, field, ["es", "s"]);
  log("snippetname field:", seen.map((s) => s.value).join(" | "));
  const stored = await sw.evaluate(async () => (await chrome.storage.local.get("snippets")).snippets[0].trigger);
  log("snippetname stored:", stored);
  const back = wentBack(seen);
  if (back.length) throw new Error(`snippetname: the field went back to an older name (${back.join(", ")})`);
  if (stored !== "address") throw new Error(`snippetname: saved ${stored}`);
  await field.pressSequentially("2", { delay: 10 });
  await opts.evaluate(() => (location.hash = "#/styles"));
  await wait(400);
  const flushed = await sw.evaluate(async () => (await chrome.storage.local.get("snippets")).snippets[0].trigger);
  log("snippetname after leaving mid-pause:", flushed);
  if (flushed !== "address2") throw new Error("snippetname: leaving the page should save the pending name");
  await opts.close();
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: false }, snippets: [] }));
}
