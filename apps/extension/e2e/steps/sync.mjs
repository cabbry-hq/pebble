import { ctx, extId, log, steps, sw, wait } from "../harness.mjs";

// Pro sync through the live server (sync.cabbry.com), with a throwaway Pro key: only when named
// (`pnpm e2e sync`), since it makes real requests. The vault is deleted at the end, from Settings.
if (steps.includes("sync")) {
  log("\n== sync: Pro sync through Pebble's server");
  const stored = (k) => sw.evaluate(async (k) => (await chrome.storage.local.get(k))[k], k);
  const until = async (what, test, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await wait(250)) if (await test()) return;
    throw new Error(`sync: ${what}`);
  };
  const key = `E2E-${crypto.randomUUID()}`;

  await sw.evaluate(
    (key) =>
      chrome.storage.local.set({
        license: { paid: true, key, source: "test" },
        syncEnabled: true,
        personalWords: ["pebblesyncword"],
        syncState: {},
      }),
    key,
  );
  await until("the first sync should finish", async () => (await stored("syncState"))?.at > 0);
  const first = await stored("syncState");
  if (first.error) throw new Error(`sync: ${first.error}`);
  const alarm = await sw.evaluate(() => chrome.alarms.get("pebble-sync"));
  if (!alarm || alarm.periodInMinutes !== 5) throw new Error("sync: the 5-minute alarm should be set");
  log("  ✓ the first sync wrote the vault, and the alarm wakes it every 5 minutes");

  // The same key on a fresh device: its words come back from the vault.
  await sw.evaluate(() => chrome.storage.local.remove(["syncBase", "personalWords", "syncState"]));
  await sw.evaluate(() => chrome.storage.local.set({ personalWords: [] }));
  await until("the words should come back from the vault", async () =>
    ((await stored("personalWords")) ?? []).includes("pebblesyncword"),
  );
  log("  ✓ a device joining with the same key gets the words back");

  // Settings deletes the synced copy and turns sync off.
  const settings = await ctx.newPage();
  await settings.goto(`chrome-extension://${extId}/options.html#/backup`);
  await settings.getByRole("button", { name: "Delete…" }).click();
  await settings.getByRole("button", { name: "Delete", exact: true }).click();
  await until("Delete should turn sync off", async () => (await stored("syncEnabled")) === false);
  await settings.close();
  log("  ✓ Delete removes the synced copy and turns sync off");

  await sw.evaluate(() =>
    chrome.storage.local.remove(["license", "syncEnabled", "syncBase", "syncState", "personalWords"]),
  );
}
