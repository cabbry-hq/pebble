import fs from "node:fs";
import os from "node:os";
import { sw, log, page, island, rewritesSettled, tabCycle, shot, wait, want } from "../harness.mjs";

// Steps: morph, reset, anchor.

if (want("morph")) {
  // Frames right after Alt goes down over the Candidate bar: the shell must keep its
  // shape (no stretched first frame), then spring to the Charge pill.
  if (fs.existsSync(`${os.homedir()}/.codex/auth.json`)) {
    const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
    await sw.evaluate(
      (t) =>
        chrome.storage.local.set({
          provider: "chatgpt",
          chatgptCredentials: {
            accessToken: t.access_token,
            refreshToken: t.refresh_token,
            idToken: t.id_token,
            accountId: t.account_id,
          },
        }),
      auth,
    );
  }
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("we will meet tommorow", { delay: 25 });
  await wait(500);
  const frames = [];
  const sample = async (label) => frames.push({ label, ...(await island()) });
  await sample("candidates");
  await page.keyboard.down("Alt");
  for (const ms of [0, 16, 33, 60, 120, 250, 500]) {
    await wait(ms === 0 ? 0 : 16);
    await sample(`alt+${ms}`);
    if (ms === 33) await shot("40-morph-early");
  }
  await shot("41-morph-charging");
  await wait(500);
  await shot("42-morph-working");
  await wait(450);
  await shot("42b-morph-sheen");
  await page.keyboard.up("Alt");
  for (const f of frames) log(f.label.padEnd(12), f.text?.slice(0, 28).padEnd(30), `x${f.x} y${f.y} ${f.w}×${f.h}`);
  for (let i = 0; i < 50; i++) {
    await wait(300);
    if ((await island())?.text.includes("refine")) break;
  }
  await wait(800);
  log(
    "rewrites settled:",
    JSON.stringify(await island()).slice(-60),
    "content:",
    await page.evaluate(() => {
      const sr = document.querySelector("pebble-island").shadowRoot;
      const r = sr.querySelector("[aria-label=Rewrites]").getBoundingClientRect();
      return `${Math.round(r.width)}x${Math.round(r.height)}`;
    }),
  );
  await shot("43-morph-rewrites");
  await page.keyboard.press("Escape");
  await wait(300);
}

if (want("reset")) {
  // Rewrites near the bottom open above the field; the next Candidate bar must
  // start fresh below the word, not where the Rewrites were.
  await page.click("#bottom");
  await page.fill("#bottom", "");
  await page.keyboard.type("this is a sentance near the botom", { delay: 10 });
  await page.keyboard.down("Alt");
  await wait(1000);
  await page.keyboard.up("Alt");
  for (let i = 0; i < 50; i++) {
    await wait(300);
    if ((await island())?.text.includes("refine")) break;
  }
  const r = await island();
  await page.keyboard.press("Escape");
  await wait(400);
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("go recieve", { delay: 25 });
  await wait(500);
  const c = await island();
  const ta = await page.locator("#ta").boundingBox();
  log(
    "rewrites box:",
    r && `y${r.y} h${r.h}`,
    "| candidates box:",
    c && `y${c.y}`,
    "| textarea top:",
    Math.round(ta.y),
    c && c.y > ta.y ? "OK (below the word)" : "WRONG",
  );
  await shot("44-reset");
}

if (want("anchor")) {
  // Rewrites, then the Composer over them, in a rich-text box: the Composer takes
  // focus, the box loses its caret, and the Island must stay where it opened.
  if (fs.existsSync(`${os.homedir()}/.codex/auth.json`)) {
    const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
    await sw.evaluate(
      (t) =>
        chrome.storage.local.set({
          provider: "chatgpt",
          chatgptCredentials: {
            accessToken: t.access_token,
            refreshToken: t.refresh_token,
            idToken: t.id_token,
            accountId: t.account_id,
          },
        }),
      auth,
    );
  }
  await page.click("#ce");
  await page.keyboard.press("Control+A");
  await page.keyboard.press("Delete");
  await page.keyboard.type("are you sure about that?", { delay: 10 });
  await page.keyboard.press("Escape");
  await wait(300);
  await page.keyboard.down("Alt");
  await wait(1100);
  await page.keyboard.up("Alt");
  for (let i = 0; i < 50; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  await wait(600);
  const rewrites = await island();
  log("rewrites:", `x${rewrites?.x} y${rewrites?.y}`, rewrites?.text.slice(0, 40));
  await page.keyboard.down("Alt");
  await wait(40);
  await page.keyboard.up("Alt");
  await wait(700);
  // The newest shell's live view: the Rewrites may still be leaving.
  const composer = await page.evaluate(() => {
    const all = document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".island") ?? [];
    const el = all[all.length - 1];
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const live = [...(el.firstElementChild?.children ?? [])].filter((slot) => !slot.hasAttribute("data-leaving"));
    const text = live.map((slot) => slot.innerText).join(" ");
    return { text: text.replace(/\s+/g, " ").trim(), x: Math.round(r.x), y: Math.round(r.y) };
  });
  log("composer:", `x${composer?.x} y${composer?.y}`, composer?.text.slice(0, 40));
  await shot("60-anchor-composer");
  if (!composer?.text.includes("Esc back")) throw new Error("anchor: the Composer did not open over the Rewrites");
  if (Math.abs(composer.x - rewrites.x) > 2 || Math.abs(composer.y - rewrites.y) > 2)
    throw new Error(`anchor: the Island moved from x${rewrites.x} y${rewrites.y} to x${composer.x} y${composer.y}`);
  // Refining shows the Style picker too, and the back hint is a button.
  if (!(await page.locator("pebble-island >> .island [data-style]").count()))
    throw new Error("anchor: the refining Composer should show the Style picker");
  await page.click("pebble-island >> button:has-text('back')");
  for (let i = 0; i < 20 && !(await island())?.text.includes("to refine"); i++) await wait(100);
  log("back clicked:", (await island())?.text.slice(-30));
  if (!(await island())?.text.includes("to refine"))
    throw new Error("anchor: clicking back should return to the Rewrites");
  // Ask for several, so Tab has a list to cycle through: typing over the
  // Rewrites opens the Composer with what's typed.
  await rewritesSettled();
  await page.keyboard.type("Give three clearly different versions", { delay: 20 });
  await wait(200);
  log(
    "instruction:",
    await page.evaluate(
      () =>
        [...document.querySelector("pebble-island").shadowRoot.querySelectorAll("[aria-label=Instruction]")].pop()
          ?.value,
    ),
  );
  await page.keyboard.press("Enter");
  await wait(500);
  await rewritesSettled(30000);
  await wait(300);
  await shot("65-three");
  await tabCycle("anchor", "ce");
  // Using a Rewrite with the list left open (its Replace button, setting off):
  // its number turns into a check.
  await sw.evaluate(() => chrome.storage.local.set({ closeRewritesAfter: [] }));
  await wait(300);
  await page.click("pebble-island >> [aria-label='Replace with Rewrite 1']");
  await wait(120);
  await shot("63-applied-mid");
  await wait(600);
  await shot("64-applied");
  const mark = await page.evaluate(() => {
    const all = document.querySelector("pebble-island").shadowRoot.querySelectorAll(".island");
    const cell = all[all.length - 1]?.querySelector("[data-rewrite='0'] .sr-only");
    return cell?.textContent ?? "(list closed)";
  });
  log("applied row shows:", mark);
  if (mark !== "Applied") throw new Error("anchor: the applied Rewrite should show a check");
  // The footer's hints are buttons: "to refine" opens the Composer, "close" closes the Island.
  const newest = (sel) =>
    page.evaluate(
      `(() => { const all = document.querySelector("pebble-island").shadowRoot.querySelectorAll(".island"); return !!all[all.length - 1]?.querySelector(${JSON.stringify(sel)}); })()`,
    );
  await page.click("pebble-island >> button:has-text('to refine')");
  for (let t = 0; t < 2000 && !(await newest("[aria-label=Instruction]")); t += 100) await wait(100);
  log("refine clicked:", (await newest("[aria-label=Instruction]")) ? "Composer open" : "no Composer");
  if (!(await newest("[aria-label=Instruction]")))
    throw new Error("anchor: clicking to refine should open the Composer");
  if (await newest(".island-sheen-once"))
    throw new Error("anchor: a Composer opened over the Rewrites should not sweep the blue band");
  await page.keyboard.press("Escape");
  await rewritesSettled();
  await page.click("pebble-island >> button:has-text('close')");
  let gone = false;
  for (let t = 0; t < 2000 && !gone; t += 100) {
    await wait(100);
    gone = !(await island());
  }
  log("close clicked:", gone ? "Island closed" : "still open");
  if (!gone) throw new Error("anchor: clicking close should close the Rewrites");
}
