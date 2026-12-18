import { keepEdges } from "@/lib/field/edit";
import type { TargetText } from "@/lib/field/field";
import type { WritingMode } from "@/lib/storage";
import { tipSignal } from "../tips";
import { hide, islandState, pinAnchorToField, setState, showMessage, type IslandSession } from "./session";

/**
 * Write Rewrite `index` the way `chosen` says (default: the Writing setting).
 * The list then closes or stays open, as "Close after" says for that mode;
 * open, the next Rewrite applied is swapped in for this one. With `linger`,
 * a closing Island stays up that long first so a button can show its check.
 * Resolves true once it's done, false if a note replaced the list instead.
 */
export async function applyRewrite(
  s: IslandSession,
  index: number,
  chosen?: WritingMode,
  linger = 0,
): Promise<boolean> {
  const st = islandState(s);
  if (st.kind !== "rewrites") return false;
  const rewrite = st.rewrites[index];
  const target = s.target;
  if (!rewrite || !s.field || !target) return false;
  const { prefs } = s.store.getState();
  const mode = chosen ?? prefs.writingMode;
  // Enter, a number or a click on the Rewrite itself always closes the
  // list. "Close the rewrites after" is for the row's Replace, Insert and
  // Copy buttons, the ones that pass a mode.
  const stay = chosen !== undefined && !prefs.closeAfter.includes(mode);
  // A Rewrite used is the moment a Tip about Styles might help.
  const used = () => (tipSignal({ kind: "rewrite-applied" }), true);
  // Close after the button's check has had its moment, unless something
  // else (typing, a new Charge) took the Island over in between.
  const close = () => {
    if (!linger) return hide(s);
    const shown = islandState(s);
    window.setTimeout(() => islandState(s) === shown && hide(s), linger);
  };
  // Left open, the list marks what was applied; the state may have moved on
  // while the clipboard was busy, so only mark the list it came from.
  const mark = () => {
    const now = islandState(s);
    if (now.kind === "rewrites" && now.rewrites === st.rewrites)
      setState(s, { ...now, applied: index, highlight: index });
  };
  // The writer may have closed the list (and opened a Composer, with its own
  // target) while the clipboard was busy: then the Island is no longer this one's.
  const movedOn = () => {
    const now = islandState(s);
    return now.kind !== "rewrites" || now.rewrites !== st.rewrites;
  };
  if (mode === "copy") {
    try {
      await navigator.clipboard.writeText(rewrite);
    } catch {
      if (movedOn()) return false;
      s.target = null;
      showMessage(s, "The page blocked copying. Try Replace or Insert.", "error");
      return false;
    }
    if (movedOn()) return used();
    if (stay) return (mark(), used());
    s.target = null;
    // The keys have no check to show, so they say it in words.
    if (linger) close();
    else showMessage(s, "Copied to the clipboard", "info");
    return used();
  }
  const f = s.field;
  // Writing moves the caret the Island points at; pinned to the Field, the
  // list stays put (and on screen) for the next pick.
  if (stay) pinAnchorToField(s, f);
  let at: TargetText | null;
  if (s.applied && f.targetIntact(s.applied)) {
    // A Rewrite applied a moment ago is still there as written: swap this one in.
    at = f.replaceTarget(s.applied, keepEdges(s.applied.text, rewrite));
  } else if (mode === "replace" && !f.targetIntact(target)) {
    // The writer typed while it was writing: replacing would lose that, so
    // add the Rewrite at the caret instead and say so.
    f.insertAtCaret(f.captureTarget() ?? target, rewrite);
    s.target = null;
    s.applied = null;
    showMessage(s, "Your text changed, so the Rewrite went at the caret.", "info");
    return false;
  } else {
    at =
      mode === "insert" ? f.insertAtCaret(target, rewrite) : f.replaceTarget(target, keepEdges(target.text, rewrite));
  }
  // Staying open needs to know where the text went; when the editor can't
  // say, close as if the setting were on.
  if (stay && at) {
    s.applied = at;
    mark();
    return used();
  }
  s.target = null;
  s.applied = null;
  close();
  return used();
}
