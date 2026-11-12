import fs from "node:fs";
import os from "node:os";
import { sw, log, page, island, shot, wait, want } from "../harness.mjs";

// Steps: swap, empty, srcdoc, reselect, pill.

if (want("swap")) {
  // Left open after a Rewrite, the list swaps the next one in for it.
  const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
  await sw.evaluate(
    (t) =>
      chrome.storage.local.set({
        provider: "chatgpt",
        writingMode: "replace",
        closeRewritesAfter: [],
        chatgptCredentials: {
          accessToken: t.access_token,
          refreshToken: t.refresh_token,
          idToken: t.id_token,
          accountId: t.account_id,
        },
      }),
    auth,
  );
  const seen = () =>
    page.evaluate(() =>
      [...(document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".island") ?? [])].some(
        (el) => Number(getComputedStyle(el).opacity) > 0,
      ),
    );
  const texts = () =>
    page.evaluate(() =>
      [...document.querySelector("pebble-island").shadowRoot.querySelectorAll("[data-rewrite] .flex-1")].map((e) =>
        e.innerText.trim(),
      ),
    );
  // Headless draws the Island slowly: type the Instruction only once the Composer has focus.
  const composer = async () => {
    await page.keyboard.down("Alt");
    await wait(40);
    await page.keyboard.up("Alt");
    for (let t = 0; t < 2000; t += 50) {
      if (
        await page.evaluate(
          () => document.querySelector("pebble-island")?.shadowRoot?.activeElement?.tagName === "TEXTAREA",
        )
      )
        return;
      await wait(50);
    }
    throw new Error("swap: the Composer never took focus");
  };
  const charge = async () => {
    await page.keyboard.down("Alt");
    await wait(1300);
    await page.keyboard.up("Alt");
    for (let i = 0; i < 60; i++) {
      await wait(300);
      if ((await island())?.text.includes("to refine")) break;
    }
  };
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type(
    "before the text. hey so i was thinking we shoud maybe meet up tommorow if your free, let me no. after the text",
    { delay: 3 },
  );
  await page.keyboard.press("Escape");
  // Select the middle sentence: the swap must stay inside it.
  await page.evaluate(() => {
    const ta = document.getElementById("ta");
    const s = ta.value.indexOf("hey so");
    ta.setSelectionRange(s, ta.value.indexOf(" after"));
  });
  // Asked through the Composer for several, so there is something to swap.
  await composer();
  await page.keyboard.type("give three clearly different versions", { delay: 5 });
  await page.keyboard.press("Enter");
  for (let i = 0; i < 60; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  const list = await texts();
  log("swap rewrites:", list);
  // The row's Replace button follows "Close the rewrites after" (off here).
  await page.click("pebble-island >> [aria-label='Replace with Rewrite 1']");
  await wait(400);
  for (let t = 0; t < 2000 && !(await seen()); t += 100) await wait(100);
  const one = await page.inputValue("#ta");
  log("swap after 1:", JSON.stringify(one), "| island:", (await island())?.text.slice(0, 40));
  if (!one.includes(list[0]) || !(await seen())) throw new Error("swap: Replace should apply and keep the list open");
  if (list.length > 1) {
    await page.click("pebble-island >> [aria-label='Replace with Rewrite 2']");
    await wait(400);
    const two = await page.inputValue("#ta");
    log("swap after 2:", JSON.stringify(two));
    if (two !== one.replace(list[0], list[1])) throw new Error("swap: 2 should take 1's place");
  }
  await page.keyboard.press("Escape");
  await wait(300);
  // A rich editor (ProseMirror) with nothing selected: the whole box swaps.
  await page.click("#pm");
  await page.keyboard.type("hey so i was thinking we shoud meet up tommorow", { delay: 3 });
  await page.keyboard.press("Escape");
  await composer();
  await page.keyboard.type("give three clearly different versions", { delay: 5 });
  await page.keyboard.press("Enter");
  for (let i = 0; i < 60; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  const rich = await texts();
  await page.click("pebble-island >> [aria-label='Replace with Rewrite 1']");
  await wait(500);
  for (let t = 0; t < 2000 && !(await seen()); t += 100) await wait(100);
  log("rich after 1:", JSON.stringify(await page.innerText("#pm")), "| shown:", await seen());
  if (!(await seen())) throw new Error("swap: the list should stay open over the rich editor");
  if (rich.length > 1) {
    await page.click("pebble-island >> [aria-label='Replace with Rewrite 2']");
    await wait(500);
    const now = await page.innerText("#pm");
    log("rich after 2:", JSON.stringify(now));
    if (now.trim() !== rich[1]) throw new Error("swap: the rich box should hold only Rewrite 2");
  }
  await page.keyboard.press("Escape");
  await wait(300);
  await page.click("#ta");
  // A number (like Enter or a click on the Rewrite) closes the list even with the setting off.
  await page.fill("#ta", "i relly want to go their tommorow");
  await charge();
  await page.keyboard.press("1");
  for (let t = 0; t < 2000 && (await seen()); t += 100) await wait(100);
  log("number with the setting off:", JSON.stringify(await page.inputValue("#ta")), "| shown:", await seen());
  if (await seen()) throw new Error("swap: a number should always close the list");
  // With "Close after replacing" on, the Replace button closes it too.
  await sw.evaluate(() => chrome.storage.local.set({ closeRewritesAfter: ["replace"] }));
  await page.fill("#ta", "i relly want to go their tommorow");
  await charge();
  await page.click("pebble-island >> [aria-label='Replace with Rewrite 1']");
  for (let t = 0; t < 3000 && (await seen()); t += 100) await wait(100);
  log("close after replacing:", JSON.stringify(await page.inputValue("#ta")), "| shown:", await seen());
  if (await seen()) throw new Error("swap: with Close after replacing on, the list should close");
  await sw.evaluate(() => chrome.storage.local.set({ closeRewritesAfter: [] }));
  await page.fill("#ta", "");
}

if (want("empty")) {
  // An empty box: the Charge key opens the Composer to ask the AI to write.
  const auth = JSON.parse(fs.readFileSync(`${os.homedir()}/.codex/auth.json`, "utf8")).tokens;
  await sw.evaluate(
    (t) =>
      chrome.storage.local.set({
        provider: "chatgpt",
        writingMode: "replace",
        chatgptCredentials: {
          accessToken: t.access_token,
          refreshToken: t.refresh_token,
          idToken: t.id_token,
          accountId: t.account_id,
        },
      }),
    auth,
  );
  await page.click("#ta");
  await page.fill("#ta", "");
  await wait(800);
  await page.keyboard.down("Alt");
  await wait(1300); // a full hold: still the Composer, never a Charge
  await page.keyboard.up("Alt");
  await wait(300);
  log(
    "hold on empty:",
    (await island())?.text,
    "| placeholder:",
    await page.evaluate(
      () => document.querySelector("pebble-island").shadowRoot.querySelector("textarea")?.placeholder,
    ),
  );
  await page.keyboard.press("Escape");
  await wait(300);
  await page.keyboard.down("Alt");
  await wait(40);
  await page.keyboard.up("Alt");
  await wait(300);
  log("tap on empty:", (await island())?.text);
  await page.keyboard.type("a one-line thank you note to a teammate", { delay: 5 });
  await page.keyboard.press("Enter");
  for (let i = 0; i < 60; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  log("written:", (await island())?.text.slice(0, 100));
  await shot("52-empty-written");
  await page.keyboard.press("1");
  await wait(300);
  log("textarea now:", JSON.stringify(await page.inputValue("#ta")));
}

if (want("srcdoc")) {
  const frame = page.frameLocator("#srcdoc-ce");
  await frame.locator("body").click();
  await wait(900); // lazy mount inside the frame
  await page.keyboard.type("go becuase", { delay: 40 });
  await wait(700);
  const inFrame = page.frames().find((f) => f.url() === "about:srcdoc");
  log(
    "island in srcdoc frame:",
    await inFrame.evaluate(
      () =>
        document
          .querySelector("pebble-island")
          ?.shadowRoot?.querySelector(".island")
          ?.innerText.replace(/\s+/g, " ")
          .trim() ?? null,
    ),
  );
  await page.keyboard.press("Tab");
  await page.keyboard.press("1");
  await wait(300);
  log("srcdoc text:", JSON.stringify(await inFrame.evaluate(() => document.body.innerText)));
}

if (want("reselect")) {
  await page.click("#reselect");
  await wait(900);
  await page.keyboard.type("go becuase", { delay: 40 });
  await wait(1400); // past the editor's selection reset
  log("reselect island after 1.4s:", (await island())?.text ?? null);
  await page.keyboard.press("ArrowLeft");
  await wait(300);
  log("after a real caret move:", (await island())?.text ?? null);
}

if (want("pill")) {
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("go becuase", { delay: 25 });
  await wait(500);
  await page.keyboard.press("Tab");
  await wait(400);
  log(
    await page.evaluate(() => {
      const sr = document.querySelector("pebble-island").shadowRoot;
      return [...sr.querySelectorAll(".island [class*='pointer-events-none']")].map((el) => {
        const r = el.getBoundingClientRect();
        const cs = getComputedStyle(el);
        return `${el.className.slice(0, 70)} | ${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)} op=${cs.opacity} tf=${cs.transform} bg=${cs.backgroundColor}`;
      });
    }),
  );
}
