/**
 * Writing into Google Docs from outside. Docs keeps its own document; it
 * hears the keyboard and the clipboard in its typing box (the empty
 * contenteditable in a hidden frame), and takes events a script sends there
 * as it takes real ones (tested 2026-11-13).
 */

/**
 * Paste `text` over the selection, or at the caret: one step for Docs' undo.
 * An empty text deletes the selection. The text lands a moment after the
 * event returns (30 to 50 ms), where the caret is by then, and Docs trims
 * the spaces at its ends.
 */
export function pasteText(box: HTMLElement, text: string): void {
  const data = new DataTransfer();
  data.setData("text/plain", text);
  box.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
}

/**
 * Type `text` as key presses, over the selection or at the caret. Docs has
 * each in its text before the event returns, spaces too, which is what this
 * is for: a long text typed this way would go through its autocorrect and
 * take a step of undo per word.
 */
export function pressKeys(box: HTMLElement, text: string): void {
  for (const key of text) {
    const code = key.codePointAt(0) ?? 0;
    const init: KeyboardEventInit = {
      key,
      keyCode: code,
      charCode: code,
      which: code,
      bubbles: true,
      cancelable: true,
    };
    box.dispatchEvent(new KeyboardEvent("keypress", init));
  }
}
