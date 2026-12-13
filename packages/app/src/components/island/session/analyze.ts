import type { WordAtCaret } from "@/lib/field/field";
import { request } from "@/lib/messages";
import { matchSnippets, SNIPPET_MARK } from "@/lib/snippets";
import type { Candidate } from "@/lib/words/engine";
import { keyboardRows } from "@/lib/words/layout";
import { tipSignal } from "../tips";
import { mayShowIn } from "./seen";
import { islandState, reanchor, restingHighlight, setState, type IslandSession } from "./session";
import { fieldLang, hasOwnSuggestions, snippetAtCaret } from "./text";

/** The Island is showing help for a Mark (opened by the pointer or the caret). */
const markHelp = (s: IslandSession) => {
  const st = islandState(s);
  return st.kind === "candidates" && !!st.mark;
};

/**
 * A word typed straight after "@" or "#" is a mention or a tag being typed: the
 * page lists its own matches under it (Facebook, Slack, X), and Candidates there
 * would cover that list. Marks leave such words alone too (marks/spelling.ts).
 */
function tagged(el: HTMLElement, w: WordAtCaret): boolean {
  const before = w.node ? w.node.data[w.start - 1] : (el as HTMLInputElement).value?.[w.start - 1];
  return before === "@" || before === "#";
}

/** Look up the word (or `;snippet`) at the caret and show its Candidates. */
export async function analyze(s: IslandSession): Promise<void> {
  const f = s.field;
  const { enabled, prefs } = s.store.getState();
  if (!f || !enabled || !prefs.candidates) return;
  // Where the page wouldn't show the Island, Candidates would only take keys.
  if (!mayShowIn(s, f.el)) return;
  const kind = islandState(s).kind;
  if (kind !== "hidden" && kind !== "candidates" && kind !== "learn") return;
  // Help for a Mark opened since the last key (typing closes it) wins over the
  // word at the caret: the pointer came to rest on that Mark after the typing.
  if (markHelp(s)) return;
  const seq = ++s.analyzeSeq;
  // Snippets only for what the writer typed: a page script setting the box's
  // text can't make the Island list them.
  const typed = s.lastInput;
  const found = typed.trusted ? snippetAtCaret(f) : null;
  const snippet = found && (!typed.data || found.word.endsWith(typed.data)) ? found : null;
  const word = snippet ?? f.wordAtCaret();
  if (!word || (!snippet && (word.word.length < 2 || tagged(f.el, word)))) {
    if (kind === "candidates") setState(s, { kind: "hidden" });
    return;
  }
  const d = s.dismissed;
  if (d && (d.start !== word.start || !word.word.startsWith(d.word))) s.dismissed = null;
  if (s.dismissed) return;
  const show = (at: WordAtCaret, list: Candidate[]) => {
    const prev = islandState(s);
    const sameWord = prev.kind === "candidates" && prev.word.start === at.start;
    s.anchor = () => {
      const r = f.wordRect(at);
      if (!r || !hasOwnSuggestions(f.el)) return r;
      const box = f.el.getBoundingClientRect();
      // Below a box's first line (X's composer lists @mentions itself, and grows
      // with the post), its edge is lines away from the word: stay at the word.
      if (r.top - box.top > r.height) return r;
      // On a search box's line, sit just outside the box, not on its text line.
      return { left: r.left, top: box.top, height: box.height };
    };
    if (!sameWord) reanchor(s, f);
    setState(s, { kind: "candidates", word: at, candidates: list, highlight: restingHighlight(s), picking: false });
  };
  if (snippet) {
    const matches = matchSnippets(snippet.word.slice(SNIPPET_MARK.length), s.snippets);
    if (matches.length) {
      show(
        snippet,
        matches.map((sn) => ({ word: sn.text, kind: "snippet", trigger: sn.trigger })),
      );
    } else if (kind === "candidates") setState(s, { kind: "hidden" });
    return;
  }
  let result;
  try {
    result = await request("words:analyze", { word: word.word, lang: fieldLang(f.el), layout: await keyboardRows() });
  } catch {
    return; // The extension reloaded under us; nothing useful to show.
  }
  if (seq !== s.analyzeSeq || s.field !== f || markHelp(s)) return;
  // The caret may have moved on while we asked: only show for where it is now.
  const at = f.wordAtCaret();
  if (!at || at.start !== word.start || at.word !== word.word || at.node !== word.node) return;
  const now = islandState(s).kind;
  if (now !== "hidden" && now !== "candidates" && now !== "learn") return;
  if (!result.candidates.length) {
    if (now === "candidates") setState(s, { kind: "hidden" });
    return;
  }
  if (result.candidates.some((c) => c.kind === "correction"))
    tipSignal({ kind: "flagged", lang: fieldLang(f.el) ?? "" });
  show(word, result.candidates);
}
