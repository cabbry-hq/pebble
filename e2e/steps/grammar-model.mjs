import { island, log, page, shot, sw, wait, want } from "../harness.mjs";

// Steps: grammar-model.

// Pebble's own grammar model, on top of Harper: Marks Harper has no rule for.
if (want("grammar-model")) {
  const grammar = () =>
    page.evaluate(() => {
      const sr = document.querySelector("pebble-island")?.shadowRoot;
      return [...(sr?.querySelectorAll(".pebble-marks .content > div.grammar") ?? [])].map((el) => {
        const b = el.firstElementChild.getBoundingClientRect();
        return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      });
    });
  const settle = async (n, label) => {
    let m = [];
    for (let t = 0; t < 10000 && m.length !== n; t += 150) {
      await wait(150);
      m = await grammar();
    }
    log(`${label}: ${m.length} grammar Marks`);
    if (m.length !== n) throw new Error(`${label}: expected ${n} grammar Marks, got ${m.length}`);
    return m;
  };
  // Neither slip has a Harper rule (checked: model off, no grammar Mark).
  const text = "Let me know if your free tomorrow. The results of the study shows a clear trend.";

  await sw.evaluate(() => chrome.storage.local.set({ grammarModelEnabled: false }));
  await page.click("#ta");
  await page.fill("#ta", "");
  await page.fill("#ta", text);
  await page.keyboard.press("Control+Home");
  // Long enough for the pause before checking and the check itself.
  await wait(2000);
  await settle(0, "model off");

  await sw.evaluate(() => chrome.storage.local.set({ grammarModelEnabled: true }));
  // A fresh text, so the check runs again (with the model loading on first use).
  const started = Date.now();
  await page.fill("#ta", `${text} `);
  await page.keyboard.press("Control+Home");
  const m = await settle(2, "model on");
  log(`first check with the model, typing to Marks: ${Date.now() - started} ms`);
  await shot("grammar-model");

  await page.mouse.move(m[0].x, m[0].y);
  await wait(500);
  const help = (await island())?.text ?? "(hidden)";
  log("hover your:", help);
  if (!help.startsWith("Wrong word") || !help.includes("you're"))
    throw new Error("model: expected 'Wrong word' → you're");
  await page.mouse.move(m[1].x, m[1].y);
  await wait(500);
  const help2 = (await island())?.text ?? "(hidden)";
  log("hover shows:", help2);
  await shot("grammar-model-hover");
  if (!help2.startsWith("Verb form") || !help2.includes("show")) throw new Error("model: expected 'Verb form' → show");
  await page.mouse.move(5, 5);
  await wait(900);

  // Warm: one more sentence typed, timed from the last key to its Mark.
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" I can't decide weather to go.");
  const warm = Date.now();
  await settle(3, "warm");
  log(`warm, last key to Marks (450 ms of it the pause before checking): ${Date.now() - warm} ms`);

  await sw.evaluate(() => chrome.storage.local.set({ grammarModelEnabled: false }));
  await page.fill("#ta", "");

  // Spanish (Pro, with its word pack): the model is its only grammar check.
  const es = "Mi madre llego tarde a la oficina porque había mucho tráfico. Compramos los casas del pueblo.";
  await sw.evaluate(
    async (words) => {
      // A small stand-in for the downloaded pack, so every word here is known.
      const cache = await caches.open("pebble-words-v1");
      await cache.put("https://pebble.invalid/words/es/ranked.txt", new Response(words.join("\n")));
      await cache.put("https://pebble.invalid/words/es/known.txt", new Response([...words].sort().join("\n")));
      await chrome.storage.local.set({ license: { paid: true, source: "test" }, languages: ["es"] });
    },
    [...new Set(es.toLowerCase().match(/\p{L}+/gu))],
  );
  await page.fill("#ta", es);
  await page.keyboard.press("Control+Home");
  await wait(2000);
  await settle(0, "Spanish, model off");

  await sw.evaluate(() => chrome.storage.local.set({ grammarModelEnabled: true }));
  const esStarted = Date.now();
  await page.fill("#ta", `${es} `);
  await page.keyboard.press("Control+Home");
  const em = await settle(2, "Spanish, model on");
  log(`first Spanish check, typing to Marks: ${Date.now() - esStarted} ms`);
  await shot("grammar-model-es");
  for (const [i, label, fix] of [
    [0, "Accent", "llegó"],
    [1, "Gender or number", "las"],
  ]) {
    await page.mouse.move(em[i].x, em[i].y);
    await wait(500);
    const h = (await island())?.text ?? "(hidden)";
    log(`hover ${fix}:`, h);
    if (!h.startsWith(label) || !h.includes(fix)) throw new Error(`model es: expected '${label}' → ${fix}`);
  }
  await page.mouse.move(5, 5);
  await wait(900);

  await sw.evaluate(async () => {
    await chrome.storage.local.set({ grammarModelEnabled: false, license: { paid: false }, languages: [] });
    const cache = await caches.open("pebble-words-v1");
    await cache.delete("https://pebble.invalid/words/es/ranked.txt");
    await cache.delete("https://pebble.invalid/words/es/known.txt");
  });
  await page.fill("#ta", "");
}
