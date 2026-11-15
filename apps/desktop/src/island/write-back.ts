import { gapAfter } from "@/lib/field/edit";
import type { WritingMode } from "@/lib/storage";
import { applyRewrite, copyText, type NativeTarget } from "~/native";

/**
 * `rewrite` with the spaces and line breaks `text` starts and ends with: a selection that took in a
 * paragraph's break (a triple click, Shift+End in Word) keeps it, though the Rewrite came back without.
 */
export function keepEdges(text: string, rewrite: string): string {
  const lead = /^\s*/.exec(text)?.[0] ?? "";
  const trail = text.trim() ? (/\s*$/.exec(text)?.[0] ?? "") : "";
  return lead + rewrite.trim() + trail;
}

/**
 * Write a Rewrite into the app the way `how` says: over target `t`, at the
 * caret, or onto the clipboard. Resolves with a note for the writer, if any;
 * rejects with what went wrong.
 */
export async function writeBack(t: NativeTarget, rewrite: string, how: WritingMode): Promise<string | null> {
  const atCaret = () => applyRewrite(t.id, gapAfter(t.beforeCaret, rewrite) + rewrite, true);
  if (how === "copy") {
    await copyText(rewrite);
    return "Copied to the clipboard";
  }
  if (how === "insert") {
    await atCaret();
    return null;
  }
  try {
    await applyRewrite(t.id, keepEdges(t.text, rewrite), false);
    return null;
  } catch (error) {
    if ((error instanceof Error ? error.message : String(error)) !== "changed") throw error;
    // The writer typed while it was writing: replacing would lose that.
    await atCaret();
    return "Your text changed, so the Rewrite went at the caret.";
  }
}
