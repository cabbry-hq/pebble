import { log, page, shot, wait, want } from "../harness.mjs";
import { HOST_FIXTURES, HOSTILE } from "../host-fixtures.mjs";

// Steps: quirks-hosts.

// Boxes whose page decides which children get drawn (see host-fixtures.mjs).
// While the Island shows, Pebble's host sits beside the Field; a host put there
// naively can go undrawn, and the Island with it, while Pebble still takes Alt
// for it (Reddit's comment box did exactly this). In each: the pill for a typo
// is drawn, and Alt opens a Composer that is drawn and has focus. Then a page
// that removes the host wherever it goes: the Island can't be shown, so Pebble
// must leave Alt and typing to the page.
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
  const mount = async (f) => {
    await page.evaluate(f.script);
    await page.evaluate((html) => {
      const wrap = document.createElement("div");
      wrap.id = "hosts-fixture";
      wrap.innerHTML = html;
      document.body.append(wrap);
    }, f.html);
    await page.click(f.field);
  };
  const unmount = async (f) => {
    if (f.cleanup) await page.evaluate(f.cleanup);
    await page.evaluate(() => document.getElementById("hosts-fixture")?.remove());
    await page.click("#ta");
    await until(async () => (await state()).parent === "(root)", 2000);
    await page.fill("#ta", "");
  };
  const tapAlt = async () => {
    await page.keyboard.down("Alt");
    await wait(60);
    await page.keyboard.up("Alt");
    await wait(700);
  };

  // HOSTS_ONLY=<name>[,<name>] runs those fixtures (and skips the hostile page).
  const only = process.env.HOSTS_ONLY?.split(",");
  for (const f of HOST_FIXTURES) {
    if (only && !only.includes(f.name)) continue;
    await mount(f);
    await page.keyboard.type("We recieve", { delay: 20 });
    // Drawn within a moment: a page that throws the host out gets it back at the root.
    await until(async () => {
      const now = await state();
      return now.text.includes("receive") && now.islandDrawn;
    });
    const { text: _, ...pill } = await state();
    log(`${f.name}: pill, host in ${pill.parent}${pill.slot ? ` slot=${pill.slot}` : ""}:`, JSON.stringify(pill));
    if (!pill.hostDrawn || !pill.islandDrawn) throw new Error(`${f.name}: the page should draw the pill`);
    if (f.inside && pill.parent !== f.inside)
      throw new Error(`${f.name}: the host should stay inside #${f.inside}, got ${pill.parent}`);

    // Alt: the Composer opens, drawn, with focus.
    await page.keyboard.press("End");
    await page.keyboard.type(" the letter.", { delay: 15 });
    await wait(300);
    await tapAlt();
    const { text: __, ...alt } = await state();
    log(`${f.name}: Alt →`, JSON.stringify(alt));
    await shot(`hosts-${f.name}`);
    if (!alt.composerFocused || !alt.islandDrawn)
      throw new Error(`${f.name}: Alt should open a Composer the page draws`);
    await page.keyboard.press("Escape");
    await wait(400);
    await unmount(f);
  }

  // Nowhere to show the Island: after one try, Alt and typing are the page's.
  if (!only) {
    await mount(HOSTILE);
    await page.keyboard.type("We recieve", { delay: 20 });
    await wait(800);
    await page.keyboard.press("End");
    await page.keyboard.type(" the letter.", { delay: 15 });
    await wait(300);
    await page.evaluate(() => (window.__keys = []));
    await tapAlt();
    const heard = await page.evaluate(() => window.__keys);
    const text = await page.inputValue(HOSTILE.field);
    log("hostile: the page heard", JSON.stringify(heard), "box:", JSON.stringify(text));
    if (!heard.includes("Alt")) throw new Error("hostile: with the Island unshowable, Alt should reach the page");
    if (text !== "We recieve the letter.") throw new Error("hostile: typing should land in the box untouched");
    await unmount(HOSTILE);
  }
}
