import fs from "node:fs";
import os from "node:os";
import { sw, log, page, island, shot, wait, want } from "../harness.mjs";

// Steps: dark, replace, sheen, composer-loader.

if (want("dark")) {
  await sw.evaluate(() => chrome.storage.local.set({ theme: "dark" }));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.addStyleTag({
    content:
      "body{background:#111;color:#eee} textarea,input,[contenteditable]{background:#1b1b1b;color:#eee;border-color:#333}",
  });
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("we can meet tommorow", { delay: 30 });
  await wait(500);
  await page.keyboard.press("Tab");
  await wait(150);
  await shot("30-dark-pick");
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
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
    await page.keyboard.down("Alt");
    await wait(450);
    await shot("31-dark-charging");
    await wait(450);
    await shot("32-dark-working");
    await page.keyboard.up("Alt");
    for (let i = 0; i < 50; i++) {
      await wait(300);
      if ((await island())?.text.includes("to refine")) break;
    }
    log("dark rewrites:", await island());
    await page.keyboard.press("ArrowDown");
    await wait(150);
    await shot("33-dark-rewrites");
  }
}

if (want("replace")) {
  // Replace with nothing selected must swap the whole box, even in an editor that
  // only learns the selection from selectionchange (ChatGPT's ProseMirror box).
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
  await page.click("#pm");
  await page.keyboard.type("are you sure abuot that", { delay: 10 });
  await page.keyboard.press("Escape");
  await page.keyboard.down("Alt");
  await wait(1300);
  await page.keyboard.up("Alt");
  for (let i = 0; i < 50; i++) {
    await wait(300);
    if ((await island())?.text.includes("to refine")) break;
  }
  const options = (await island())?.text;
  await page.keyboard.press("1");
  await wait(300);
  log("rewrites:", options?.slice(0, 80));
  log("editor now:", JSON.stringify(await page.innerText("#pm")));
}

if (want("sheen")) {
  // The Composer opens with one sweep of the blue band, then it's gone.
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.keyboard.type("we will meet soon", { delay: 10 });
  await page.keyboard.press("Escape");
  await page.keyboard.down("Alt");
  await wait(60);
  await page.keyboard.up("Alt");
  const swept = await page
    .waitForFunction(
      () => !!document.querySelector("pebble-island").shadowRoot.querySelector(".island-sheen-once"),
      null,
      { timeout: 2000 },
    )
    .then(
      () => true,
      () => false,
    );
  log("sheen on a fresh Composer:", swept);
  if (!swept) throw new Error("sheen: a fresh Composer should sweep the blue band");
  for (const [ms, step] of [
    [400, 400],
    [700, 300],
    [1500, 800],
  ]) {
    await wait(step);
    await shot(`50-sheen-${ms}`);
  }
  log(
    "sheen after 1.5s:",
    await page.evaluate(() => !!document.querySelector("pebble-island").shadowRoot.querySelector(".island-sheen-once")),
  );
}

if (want("composer-loader")) {
  // Sent from the Composer: the waiting pill opens already working; its loader must still morph.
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
  await page.click("#ta");
  await page.fill("#ta", "are yous sure");
  await page.keyboard.press("End");
  await wait(800); // the Island mounts lazily on first focus
  await page.keyboard.down("Alt");
  await wait(60);
  await page.keyboard.up("Alt");
  await wait(400);
  log(
    "after tap:",
    (await island())?.text,
    "| focus:",
    await page.evaluate(() => {
      const a = document.activeElement;
      return (
        a?.tagName + (a?.shadowRoot?.activeElement ? " > " + a.shadowRoot.activeElement.tagName : "") + " #" + a?.id
      );
    }),
    "| page ta:",
    JSON.stringify(await page.inputValue("#ta")),
  );
  const ident = () =>
    page.evaluate(() => {
      const t = document.querySelector("pebble-island").shadowRoot.querySelector("textarea");
      if (!t) return "no textarea";
      t.dataset.seen = (Number(t.dataset.seen ?? 0) + 1).toString();
      return `seen=${t.dataset.seen} focused=${document.querySelector("pebble-island").shadowRoot.activeElement === t}`;
    });
  log("textarea now:", await ident());
  await wait(10);
  log("textarea +10ms:", await ident());
  await wait(2200);
  log("textarea +2.2s:", await ident());
  await page.keyboard.type("make it polite", { delay: 5 });
  await page.keyboard.press("Enter");
  await wait(250);
  log(
    "after send:",
    (await island())?.text,
    await page.evaluate(
      () => document.querySelector("pebble-island")?.shadowRoot?.querySelectorAll(".island svg").length,
    ),
  );
  const sample = () =>
    page.evaluate(() => {
      const svg = document.querySelector("pebble-island")?.shadowRoot?.querySelector(".island svg");
      const path = svg?.querySelector("path");
      return svg ? `${getComputedStyle(svg).transform} | ${path?.getAttribute("d")?.slice(0, 24)}` : "no loader";
    });
  const a = await sample();
  await wait(400);
  const b = await sample();
  log("loader frame A:", a);
  log("loader frame B:", b);
  log(a !== b ? "OK: the loader is morphing" : "WRONG: the loader is frozen");
  await shot("51-composer-loader");
}
