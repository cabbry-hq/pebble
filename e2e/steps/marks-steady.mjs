import { island, log, page, wait, want } from "../harness.mjs";

// Steps: steadymarks.
//
// An underline plays its entrance once, when its Mark is found. Hovering,
// opening and closing the Island, moving the caret, typing that adds no
// mistake, scrolling, resizing and refocusing must leave shown Marks still.

const TEXT = "I beleive the letter came becuase their is alot of work.";

const marks = () =>
  page.evaluate(() => {
    const sr = document.querySelector("pebble-island")?.shadowRoot;
    return [...(sr?.querySelectorAll(".pebble-marks .content > div") ?? [])].map((el) => {
      const b = el.firstElementChild?.getBoundingClientRect();
      return { x: b?.x ?? 0, y: b?.y ?? 0, w: b?.width ?? 0, h: b?.height ?? 0 };
    });
  });

const settle = async (n) => {
  let m = [];
  let last = "";
  for (let t = 0; t < 8000; t += 150) {
    m = await marks();
    const key = JSON.stringify(m);
    if (m.length === n && key === last) return m;
    last = key;
    await wait(150);
  }
  throw new Error(`steadymarks: expected ${n} Marks, got ${m.length}`);
};

/** Underlines that played their entrance since the last call, as "kind@x", "×n" when more than once. */
const replays = () =>
  page.evaluate(() => {
    const sr = document.querySelector("pebble-island").shadowRoot;
    if (!window.__entered) {
      window.__entered = new Map();
      sr.addEventListener(
        "animationstart",
        (e) => {
          const m = e.target.closest?.(".pebble-marks .content > div");
          if (m) window.__entered.set(m, (window.__entered.get(m) ?? 0) + 1);
        },
        true,
      );
    }
    const out = [...window.__entered].map(([m, n]) => {
      const x = Math.round(m.firstElementChild?.getBoundingClientRect().x ?? -1);
      return `${m.classList[0]}@${x}${n > 1 ? `×${n}` : ""}`;
    });
    window.__entered.clear();
    return out;
  });

const hover = async (m) => {
  await page.mouse.move(m.x + m.w / 2, m.y + m.h / 2);
  await wait(500);
};
const away = async () => {
  await page.mouse.move(5, 5);
  // Past the 800ms the host waits before it goes back to the page's root.
  await wait(1300);
};

if (want("steadymarks")) {
  await page.click("#ta");
  await page.fill("#ta", TEXT);
  await page.keyboard.press("Control+Home");
  const m = await settle(4);
  await wait(400);
  await replays();

  const steps = {
    "hover a Mark (Island opens)": () => hover(m[0]),
    "pointer away (Island closes, host goes home)": away,
    "hover another Mark": () => hover(m[1]),
    "straight to a third Mark": () => hover(m[3]),
    "away again": away,
    "caret into a Mark": async () => {
      await page.keyboard.press("Control+Home");
      for (let i = 0; i < 3; i++) await page.keyboard.press("ArrowRight");
      await wait(500);
    },
    "caret out of it": async () => {
      await page.keyboard.press("Control+Home");
      await wait(1300);
    },
    "type at the end, no new mistake": async () => {
      await page.keyboard.press("Control+End");
      await page.keyboard.type(" Thanks", { delay: 30 });
      await wait(1500);
    },
    "click outside, then back in": async () => {
      await page.mouse.click(5, 5);
      await wait(300);
      await page.click("#ta");
      await wait(1200);
    },
    "scroll the page": async () => {
      await page.mouse.wheel(0, 120);
      await wait(300);
      await page.mouse.wheel(0, -120);
      await wait(300);
    },
    "resize the window": async () => {
      const v = page.viewportSize();
      await page.setViewportSize({ width: v.width - 40, height: v.height });
      await wait(400);
      await page.setViewportSize(v);
      await wait(400);
    },
    "Alt (Composer), then Esc": async () => {
      await page.keyboard.down("Alt");
      await wait(60);
      await page.keyboard.up("Alt");
      await wait(700);
      await page.keyboard.press("Escape");
      await wait(1300);
    },
  };

  const bad = [];
  for (const [name, act] of Object.entries(steps)) {
    await act();
    const played = await replays();
    const shown = (await marks()).length;
    const up = (await island()) ? ", Island up" : "";
    log(`  ${played.length ? "FAIL" : "ok  "} ${name}: ${played.join(" ") || "none replayed"}, ${shown} Marks${up}`);
    if (played.length) bad.push(`${name} (${played.join(" ")})`);
  }
  // A new mistake still plays its entrance, once.
  await page.click("#ta");
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" for wrting", { delay: 30 });
  await page.keyboard.press("Control+Home");
  await settle(5);
  const fresh = await replays();
  log(`  ${fresh.length === 1 ? "ok  " : "FAIL"} a new mistake: ${fresh.join(" ") || "no entrance"}`);
  if (fresh.length !== 1) bad.push(`a new mistake should enter alone (${fresh.join(" ") || "none"})`);
  await page.mouse.move(5, 5);
  log(`steadymarks: ${bad.length ? `${bad.length} actions replayed underlines` : "no replays"}`);
  if (bad.length) throw new Error(`steadymarks: ${bad.join("; ")}`);
}
