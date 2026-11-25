import path from "node:path";
import { ctx, extId, log, SHOTS, sw, wait, want } from "../harness.mjs";

// Steps: popupstyles.
//
// The popup's Style select under worst-case data (break-ui): Style names come
// from the Styles page (32 characters at most, STYLE_NAME_MAX) or a backup, a
// host can be any length. Data goes in through storage, as the real popup gets it.

const LONG_HOST = "customer-support.northwind-industries-holdings.example.com";
const style = (id, name) => ({ id, name, prompt: "Rewrite it" });

const DATA = {
  demo: { host: "localhost", styles: [style("default", "Default"), style("casual", "Casual")], pick: null },
  worst: {
    host: LONG_HOST,
    styles: [
      style("default", "Default"),
      style("long", "Weekly status update for leaders"), // 32: the most the Styles page takes
      style("jo", "Jo"),
      style("empty", ""),
      style("emoji", "🎯 Sales follow-up"),
      style("compound", "Kundendienstantwortvorlagen"),
      style("arabic", "رسمي ومهذب للعملاء الجدد"),
      style("viet", "Tiếng Việt lịch sự, ngắn gọn"),
      style("caps", "MAKE IT SHORTER AND WARMER"),
    ],
    pick: "long",
  },
  one: { host: "localhost", styles: [style("default", "Default")], pick: null },
  many: {
    host: "mail.google.com",
    styles: Array.from({ length: 30 }, (_, i) => style(`s${i}`, i ? `Casual ${i + 1}` : "Default")),
    pick: "s29",
  },
};

if (want("popupstyles")) {
  const problems = [];
  for (const scheme of ["light", "dark"]) {
    for (const [name, d] of Object.entries(DATA)) {
      await sw.evaluate(
        (d) =>
          chrome.storage.local.set({
            license: { paid: true, source: "test" },
            rewritesEnabled: true,
            styles: d.styles,
            defaultStyleId: "default",
            siteStyles: d.pick ? { [d.host]: d.pick } : {},
          }),
        d,
      );
      const pop = await ctx.newPage();
      await pop.emulateMedia({ colorScheme: scheme });
      await pop.setViewportSize({ width: 340, height: 600 });
      const tab = { id: 1, active: true, status: "loading", url: `https://${d.host}/inbox`, title: "Inbox" };
      await pop.addInitScript((t) => {
        const q = chrome.tabs.query;
        chrome.tabs.query = async (o) => (o && o.active ? [t] : q(o));
        window.close = () => {};
      }, tab);
      await pop.goto(`chrome-extension://${extId}/popup.html`);
      await pop.getByRole("combobox").waitFor();
      // A real popup is as tall as its content.
      const height = await pop.evaluate(() => document.querySelector("main").getBoundingClientRect().height);
      await pop.setViewportSize({ width: 340, height: Math.ceil(height) });
      await wait(200);
      await pop.screenshot({ path: path.join(SHOTS, `70-${scheme}-${name}-closed.png`) });
      await pop.getByRole("combobox").click();
      await pop.getByRole("listbox").waitFor();
      await wait(250);
      await pop.screenshot({ path: path.join(SHOTS, `71-${scheme}-${name}-open.png`) });

      const found = await pop.evaluate(() => {
        const out = [];
        const vw = document.documentElement.clientWidth;
        const vh = document.documentElement.clientHeight;
        if (document.documentElement.scrollWidth > vw)
          out.push(`page scrolls sideways (${document.documentElement.scrollWidth}px)`);
        const list = document.querySelector("[data-slot=select-content]").getBoundingClientRect();
        if (list.left < 0 || list.right > vw)
          out.push(`list runs off the side (${Math.round(list.left)}…${Math.round(list.right)})`);
        if (list.top < 0 || list.bottom > vh + 1)
          out.push(`list runs off the top or bottom (${Math.round(list.top)}…${Math.round(list.bottom)} of ${vh})`);
        for (const o of document.querySelectorAll("[role=option]")) {
          const text = o.querySelector("[data-slot=select-item] > *:first-child") ?? o.firstElementChild;
          const t = text.getBoundingClientRect();
          const tick = o.querySelector("svg")?.getBoundingClientRect();
          if (tick && t.right > tick.left + 0.5) out.push(`"${o.textContent}" runs under the tick`);
          if (t.right > o.getBoundingClientRect().right) out.push(`"${o.textContent}" overflows its row`);
        }
        // The trigger's label: whole, or cut with an ellipsis, never mid-letter.
        const value = document.querySelector("[data-slot=select-value]");
        const cs = getComputedStyle(value);
        if (value.scrollWidth > value.clientWidth && cs.textOverflow !== "ellipsis")
          out.push(`trigger label "${value.textContent}" is cut with no ellipsis`);
        const trigger = document.querySelector("[data-slot=select-trigger]").getBoundingClientRect();
        const row = document.querySelector("[data-slot=select-trigger]").parentElement.getBoundingClientRect();
        if (trigger.right > row.right + 0.5) out.push("trigger runs past its row");
        return out;
      });
      for (const f of found) problems.push(`${scheme}/${name}: ${f}`);
      await pop.keyboard.press("Escape");
      await pop.close();
    }
  }
  await sw.evaluate(() => chrome.storage.local.set({ license: { paid: false }, siteStyles: {} }));
  log(`popupstyles: ${problems.length ? problems.join("\n  ") : "no overlaps or overflow in any state"}`);
  if (problems.length) throw new Error(`popupstyles: ${problems.length} problem(s)`);
}
