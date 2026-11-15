import { Editor, EditorState } from "draft-js";
import { useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { createEditor, Node } from "slate";
import { Editable, ReactEditor, Slate, withReact } from "slate-react";

// Real rich-text editors for the editors e2e step (bundled by e2e/steps/editors.mjs):
// Draft.js as X's post composer runs it, and Slate as Discord's message box does.
// Each mounts in a fixed box and reports its own model's text through
// window.editorText(), which is what the page would post.

const box = {
  position: "fixed",
  left: 120,
  top: 90,
  width: 560,
  minHeight: 120,
  padding: 12,
  background: "#fff",
  border: "1px solid #ccc",
  borderRadius: 16,
  font: "16px/1.4 sans-serif",
  whiteSpace: "pre-wrap",
  zIndex: 5,
};

function DraftFixture() {
  const [state, setState] = useState(() => EditorState.createEmpty());
  const latest = useRef(state);
  latest.current = state;
  window.editorText = () => latest.current.getCurrentContent().getPlainText();
  // A busy page (X) renders the editor's new state late; `draftLag` holds a commit back that long.
  const onChange = (next) => (window.draftLag ? setTimeout(() => setState(next), window.draftLag) : setState(next));
  return (
    <div style={box}>
      <Editor
        editorState={state}
        onChange={onChange}
        placeholder="What is happening?!"
        role="textbox"
        ariaMultiline
        ariaAutoComplete="list"
        webDriverTestID="tweetTextarea_0"
      />
    </div>
  );
}

const emptySlate = [{ type: "paragraph", children: [{ text: "" }] }];

function SlateFixture() {
  const editor = useMemo(() => withReact(createEditor()), []);
  window.editorText = () => editor.children.map((n) => Node.string(n)).join("\n");
  window.slateEditor = editor;
  return (
    <div style={box}>
      <Slate editor={editor} initialValue={emptySlate}>
        <Editable id="slate" placeholder="Message #general" />
      </Slate>
    </div>
  );
}

/**
 * Slate as Discord's build runs it: it doesn't catch up with a selection set
 * just before a \`beforeinput\`, and acts on the one it knew (its model's),
 * unless the event names the range it replaces. Put back before Slate hears it.
 */
window.slateLate = () => {
  if (window.slateIsLate) return;
  window.slateIsLate = true;
  window.addEventListener(
    "beforeinput",
    (e) => {
      const editor = window.slateEditor;
      if (e.isTrusted || !editor?.selection) return;
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(ReactEditor.toDOMRange(editor, editor.selection));
    },
    true,
  );
};

const FIXTURES = { draft: DraftFixture, slate: SlateFixture };
let root = null;
let el = null;
window.mountEditor = (name) => {
  el = document.createElement("div");
  document.body.append(el);
  root = createRoot(el);
  const Fixture = FIXTURES[name];
  root.render(<Fixture />);
};
window.unmountEditor = () => {
  root?.unmount();
  el?.remove();
  window.editorText = undefined;
  window.draftLag = 0;
};
