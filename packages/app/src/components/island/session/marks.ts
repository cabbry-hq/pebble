import { quietly } from "@/lib/extension-context";
import { fieldFor } from "@/lib/field/field";
import { MarksController } from "@/lib/marks/controller";
import { request } from "@/lib/messages";
import * as settings from "@/lib/storage";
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
    open(mark, word, anchor, via, el, atEnd, space) {
      const st = islandState(s);
      // Help for a Mark never covers a Composer, Rewrites or a Charge.
      if (st.kind !== "hidden" && st.kind !== "candidates" && st.kind !== "learn") return;
      if (!mark.candidates.length) return;
      // Focus may have gone to a button meanwhile: a pick still fixes the Field the Mark is in.
      if (s.field?.el !== el) s.field = fieldFor(el);
      s.anchor = anchor;
      if (st.kind !== "candidates" || st.mark !== mark) reanchor(s, s.field);
      setState(s, {
        kind: "candidates",
        word,
        candidates: mark.candidates,
        // Just after the word, nothing is picked even with "Select the first suggestion":
        // Enter there ends the line, as the writer meant, rather than taking a fix.
        highlight: atEnd ? -1 : restingHighlight(s),
        picking: false,
        mark,
        via,
        space,
      });
    },
    leave(via) {
      const st = islandState(s);
      if (st.kind === "candidates" && st.mark && st.via === via) hide(s);
    },
    gone(field) {
      // Help for a Mark in a Field that's locked, hidden or fading out has nothing left to fix.
      const st = islandState(s);
      if (st.kind === "candidates" && st.mark && s.field?.el === field) hide(s);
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
  // What counts as a mistake changed: the Marks shown were found under the old rules.
  const recheck = () => marks.recheck();
  const unwatch = [
    settings.grammarEnabled.watch(recheck),
    settings.englishVariant.watch(recheck),
    settings.languages.watch(recheck),
    settings.license.watch(recheck),
    settings.personalWords.watch(recheck),
  ];
  const unsubscribe = s.store.subscribe((now, before) => {
    if (now.enabled !== before.enabled || now.prefs !== before.prefs) sync();
    const was = before.state.kind === "candidates" ? before.state.mark : undefined;
    const is = now.state.kind === "candidates" ? now.state.mark : undefined;
    if (was && !is) marks.closed();
  });
  return () => {
    unwatch.forEach((u) => quietly(u));
    unsubscribe();
    marks.destroy();
    s.marks = null;
  };
}
