// The sites sweep.mjs checks: the editors people write in most, as their own
// pages build them. `sel` finds the box (it must be empty, or the site is left
// alone, unless it's a `demo` page whose sample text may go); `open` is clicked
// first, to open a collapsed box. Pages only: the sweep doesn't reach into
// frames (Tiptap's and the Quill playground's examples are framed; ProseMirror
// and quilljs.com cover those editors).
//
// Left out on purpose: Gmail and LinkedIn save a draft as soon as you type,
// and Discord shows "typing…" to the other people in the channel.
export const SWEEP_SITES = [
  { name: "ProseMirror", url: "https://prosemirror.net/examples/basic/", sel: ".ProseMirror", demo: true },
  { name: "Lexical", url: "https://playground.lexical.dev/", sel: ".ContentEditable__root", demo: true },
  { name: "Slate", url: "https://www.slatejs.org/examples/plaintext", sel: "[data-slate-editor]", demo: true },
  { name: "Quill", url: "https://quilljs.com/", sel: ".ql-editor", demo: true },
  {
    name: "CKEditor 5",
    url: "https://ckeditor.com/docs/ckeditor5/latest/examples/builds/classic-editor.html",
    sel: ".ck-editor__main > .ck-editor__editable",
    demo: true,
  },
  {
    // A web component with named slots only: the comment box that hid the Island.
    name: "Reddit",
    url: "https://www.reddit.com/r/rct/comments/1yhtzjc/were_an_independent_studio_in_london_building/",
    open: "comment-composer-host",
    sel: "shreddit-composer [contenteditable='true']",
    settle: 6000,
  },
  { name: "X", url: "https://x.com/compose/post", sel: "div[data-testid='tweetTextarea_0']", settle: 6000 },
  {
    name: "GitHub",
    url: "https://github.com/cabbry-hq/pebble/issues/new",
    sel: "textarea[aria-label='Markdown value'], textarea[name='issue[body]'], #issue_body",
    settle: 5000,
  },
];
