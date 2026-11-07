import { MarksController } from "@/lib/marks/controller";
import { request } from "@/lib/messages";
import { hide, islandState, reanchor, restingHighlight, setState, type IslandSession } from "./session";

/**
 * Marks for this session's page: underlines drawn in the Island's shadow
 * root, and help in the Island when the pointer rests on one or the caret
 * goes into one. Returns a stop.
 */
export function startMarks(s: IslandSession): () => void {
  const shadow = s.shadowHost.shadowRoot;
  if (!shadow) return () => {};
  const marks = new MarksController(shadow, {
    check: (text, lang) => request("marks:check", { text, lang }),
    open(mark, word, anchor, via) {
      const st = islandState(s);
      // Help for a Mark never covers a Composer, Rewrites or a Charge.
      if (st.kind !== "hidden" && st.kind !== "candidates" && st.kind !== "learn") return;
      if (!mark.candidates.length) return;
      s.anchor = anchor;
      if (st.kind !== "candidates" || st.mark !== mark) reanchor(s, s.field);
      setState(s, {
        kind: "candidates",
        word,
        candidates: mark.candidates,
        highlight: restingHighlight(s),
        picking: false,
        mark,
        via,
      });
    },
    leave(via) {
      const st = islandState(s);
      if (st.kind === "candidates" && st.mark && st.via === via) hide(s);
    },
    overOwnUi: (e) => e.composedPath().includes(s.shadowHost),
  });
  s.marks = marks;
  const sync = () => {
    const { enabled, prefs } = s.store.getState();
    marks.setEnabled(enabled && prefs.marks);
    marks.setStyle(prefs.markStyle);
  };
  sync();
  const unsubscribe = s.store.subscribe((now, before) => {
    if (now.enabled !== before.enabled || now.prefs !== before.prefs) sync();
    const was = before.state.kind === "candidates" ? before.state.mark : undefined;
    const is = now.state.kind === "candidates" ? now.state.mark : undefined;
    if (was && !is) marks.closed();
  });
  return () => {
    unsubscribe();
    marks.destroy();
    s.marks = null;
  };
}
