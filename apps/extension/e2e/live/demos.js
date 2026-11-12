const SITES = [
  { name: "ProseMirror", url: "https://prosemirror.net/examples/basic/", sel: ".ProseMirror" },
  { name: "Tiptap", url: "https://tiptap.dev/docs/examples/basics/default-text-editor", sel: ".tiptap, .ProseMirror" },
  { name: "Lexical", url: "https://playground.lexical.dev/", sel: ".ContentEditable__root, [contenteditable=true]" },
  { name: "Slate", url: "https://www.slatejs.org/examples/richtext", sel: "[data-slate-editor]" },
  { name: "Quill", url: "https://quilljs.com/", sel: ".ql-editor" },
  { name: "Draft.js", url: "https://draftjs.org/", sel: ".public-DraftEditor-content" },
  { name: "CKEditor 5", url: "https://ckeditor.com/ckeditor-5/demo/feature-rich/", sel: ".ck-editor__editable" },
  { name: "TinyMCE (iframe)", url: "https://www.tiny.cloud/docs/tinymce/latest/basic-example/", sel: "body#tinymce" },
  { name: "CodeMirror (should stay off)", url: "https://codemirror.net/", sel: ".cm-content", off: true },
  {
    name: "Monaco (should stay off)",
    url: "https://microsoft.github.io/monaco-editor/playground.html",
    sel: ".monaco-editor textarea, .monaco-editor .view-lines",
    off: true,
  },
];
const results = [];
for (const site of SITES) {
  const r = { site: site.name };
  let page;
  try {
    page = await h.open(context, site.url, 4000);
    let target = null;
    for (const frame of page.frames()) {
      const el = await frame.$(site.sel).catch(() => null);
      if (el && (await el.isVisible().catch(() => false))) {
        target = { frame, el };
        break;
      }
    }
    if (!target) {
      r.error = "editor not found";
      results.push(r);
      await page.close();
      continue;
    }
    r.frame = target.frame === page.mainFrame() ? "main" : "iframe";
    await target.el.click({ timeout: 5000, force: true });
    await page.keyboard.press("Control+End");
    await page.keyboard.press("End");
    await h.wait(300);
    Object.assign(r, await h.spellCheck(page, { prefix: " " }));
  } catch (e) {
    r.error = String(e.message).split("\n")[0].slice(0, 120);
  }
  results.push(r);
  if (page) await page.close().catch(() => {});
}
return results;
