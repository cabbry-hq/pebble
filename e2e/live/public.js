const focusIn = (sel) => async (page) => {
  for (const f of page.frames()) {
    const ok = await f
      .evaluate((sel) => {
        const el = [...document.querySelectorAll(sel)].find((e) => e.getBoundingClientRect().height > 10);
        if (!el) return false;
        el.scrollIntoView({ block: "center" });
        el.focus();
        if (el.isContentEditable) {
          const r = document.createRange();
          r.selectNodeContents(el);
          r.collapse(false);
          getSelection().removeAllRanges();
          getSelection().addRange(r);
        }
        return true;
      }, sel)
      .catch(() => false);
    if (ok) return f === page.mainFrame() ? "main" : f.url().slice(0, 50);
  }
  return null;
};
const SITES = [
  {
    name: "Google search",
    url: "https://www.google.com/",
    focus: focusIn("textarea[name=q], input[name=q]"),
    clear: true,
  },
  {
    name: "Wikipedia search",
    url: "https://en.wikipedia.org/wiki/Main_Page",
    focus: focusIn("input[name=search]"),
    clear: true,
  },
  { name: "Google Translate", url: "https://translate.google.com/", focus: focusIn("textarea"), clear: true },
  {
    name: "WordPress Gutenberg",
    url: "https://wordpress.org/gutenberg/",
    focus: async (page) => {
      await h.wait(4000);
      for (const f of page.frames()) {
        const el = await f.$(".block-editor-rich-text__editable, p[contenteditable=true]").catch(() => null);
        if (el && (await el.isVisible().catch(() => false))) {
          await el.click({ force: true });
          await page.keyboard.press("End");
          return f === page.mainFrame() ? "main" : "iframe";
        }
      }
      return null;
    },
  },
  {
    name: "Excalidraw (text over canvas)",
    url: "https://excalidraw.com/",
    focus: async (page) => {
      await page.keyboard.press("Escape");
      await page.keyboard.press("t");
      await page.mouse.click(500, 400);
      await h.wait(500);
      return (await page.$("textarea.excalidraw-wysiwyg")) ? "main" : null;
    },
  },
];
const results = [];
for (const site of SITES) {
  const r = { site: site.name };
  let page;
  try {
    page = await h.open(context, site.url, 3500);
    r.where = await site.focus(page);
    if (!r.where) r.error = "field not found";
    else Object.assign(r, await h.spellCheck(page, { prefix: site.clear ? "" : " " }));
    if (site.clear) await h.clear(page);
  } catch (e) {
    r.error = String(e.message).split("\n")[0].slice(0, 120);
  }
  results.push(r);
  if (page) await page.close().catch(() => {});
}
return results;
