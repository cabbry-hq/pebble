// Shared runner: SITES must be defined above this line by the caller.
const results = [];
for (const site of SITES) {
  const r = { site: site.name };
  let page;
  try {
    page = await h.open(context, site.url, site.settle ?? 4500);
    if (site.before) await site.before(page);
    const el = await (async () => {
      for (let i = 0; i < 6; i++) {
        for (const f of page.frames()) {
          const found = await f.$(site.sel).catch(() => null);
          if (found && (await found.isVisible().catch(() => false))) return found;
        }
        await h.wait(1000);
      }
      return null;
    })();
    if (!el) {
      r.error = "field not found";
      results.push(r);
      await page.close();
      continue;
    }
    await el.click({ force: true });
    await h.wait(1200); // let the Island mount on first focus
    if (site.off) {
      await page.keyboard.type(" becuase", { delay: 45 });
      await h.wait(800);
      r.island = await h.island(page);
      r.picked = r.island ? "SHOULD BE OFF" : "stayed off";
    } else Object.assign(r, await h.spellCheck(page, { prefix: site.prefix ?? "" }));
    r.mode = await page.evaluate(() => getComputedStyle(document.documentElement).colorScheme || "");
    await h.clear(page);
    r.clearedTo = ((await h.fieldText(page)) ?? "").slice(0, 20);
    if (site.screenshot) await page.screenshot({ path: `${site.screenshot}` });
  } catch (e) {
    r.error = String(e.message).split("\n")[0].slice(0, 140);
  }
  results.push(r);
  if (page) await page.close().catch(() => {});
}
return results;
