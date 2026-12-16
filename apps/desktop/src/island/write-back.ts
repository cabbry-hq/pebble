import { gapAfter, keepEdges } from "@/lib/field/edit";
import type { WritingMode } from "@/lib/storage";
import { applyRewrite, copyText, type NativeTarget } from "~/native";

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
