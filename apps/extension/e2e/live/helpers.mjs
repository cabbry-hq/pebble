// Helpers for live checks in your own Chrome (see driver.mjs).
// Rules: type only into empty boxes, never press Enter in a composer, never
// click send/post/save, and clear what was typed before leaving.

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Our extension's service worker in this browser, if it's loaded. */
export async function extension(context) {
  for (const sw of context.serviceWorkers()) {
    if (!sw.url().startsWith("chrome-extension://")) continue;
    try {
      const name = await sw.evaluate(() => chrome.runtime.getManifest().name);
      // A release build ("Pebble: Spell Checker, …"), not a dev build ("Dev: Pebble").
      if (name.startsWith("Pebble")) return sw;
    } catch {
      // Another extension's worker.
    }
  }
  return null;
}

/** Opens a new tab (never reuses yours). */
export async function open(context, url, settle = 2500) {
  const page = await context.newPage();
  await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45_000 }).catch(() => {});
  await wait(settle);
  return page;
}

/** The Island's text and box, from its open shadow root (searches same-origin frames too). */
export async function island(page) {
  for (const frame of page.frames()) {
    const found = await frame
      .evaluate(() => {
        const host = document.querySelector("pebble-island");
        const el = host?.shadowRoot?.querySelector(".island");
        if (!el) return host ? "mounted" : null;
        const r = el.getBoundingClientRect();
        return {
          text: el.innerText.replace(/\s+/g, " ").trim().slice(0, 90),
          x: Math.round(r.x),
          y: Math.round(r.y),
          w: Math.round(r.width),
          h: Math.round(r.height),
        };
      })
      .catch(() => null);
    if (found && found !== "mounted")
      return { frame: frame === page.mainFrame() ? "main" : frame.url().slice(0, 60), ...found };
  }
  return null;
}

/** Where focus really is (through shadow roots and same-origin iframes). */
export async function focused(page) {
  return page.evaluate(() => {
    let el = document.activeElement;
    const chain = [];
    while (el) {
      chain.push(`${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.isContentEditable ? "[ce]" : ""}`);
      const next = el.shadowRoot?.activeElement ?? (el.tagName === "IFRAME" ? el.contentDocument?.activeElement : null);
      if (!next || next === el) break;
      el = next;
    }
    return chain.join(" > ");
  });
}

/** Text of the focused field, in whichever frame has focus. */
export async function fieldText(page) {
  for (const frame of page.frames()) {
    const text = await frame
      .evaluate(() => {
        if (!document.hasFocus()) return null;
        let el = document.activeElement;
        while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement;
        if (!el || el.tagName === "IFRAME" || (el === document.body && !el.isContentEditable)) return null;
        return "value" in el && typeof el.value === "string" ? el.value : el.innerText;
      })
      .catch(() => null);
    if (text !== null) return text;
  }
  return null;
}

/** Select all in the focused field and delete it. */
export async function clear(page) {
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Backspace");
  await wait(200);
}

/**
 * The standard spelling check in whatever field is focused: type a misspelling,
 * see the Island, pick with Tab + 1, confirm the text, then clear.
 */
export async function spellCheck(page, { word = "becuase", expect = "because", prefix = "" } = {}) {
  const out = {};
  await page.keyboard.type(`${prefix}${word}`, { delay: 45 });
  await wait(700);
  out.island = await island(page);
  await page.keyboard.press("Tab");
  await wait(250);
  out.focusAfterTab = await focused(page);
  await page.keyboard.press("1");
  await wait(400);
  const text = (await fieldText(page)) ?? "";
  out.text = text.slice(-40);
  out.picked = text.includes(expect);
  return out;
}

/** The Marks drawn now, in whichever frame holds Pebble's layer: each one's kind and box. */
export async function marks(page) {
  const all = [];
  for (const frame of page.frames()) {
    const found = await frame
      .evaluate(() =>
        [
          ...(document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".pebble-marks .content > div") ??
            []),
        ].map((el) => {
          const b = el.firstElementChild?.getBoundingClientRect();
          return {
            kind: el.className.split(" ")[0],
            x: Math.round(b?.x ?? 0),
            y: Math.round(b?.y ?? 0),
            w: Math.round(b?.width ?? 0),
          };
        }),
      )
      .catch(() => []);
    all.push(...found);
  }
  return all;
}

/** Wait for `ok()` to hold, up to `ms`; its last answer either way. */
export async function until(ok, ms = 5000) {
  let last;
  for (let t = 0; t < ms; t += 150) {
    last = await ok();
    if (last) return last;
    await wait(150);
  }
  return last;
}
