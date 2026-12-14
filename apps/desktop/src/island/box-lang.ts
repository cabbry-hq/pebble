import { request } from "@/lib/messages";

/**
 * The language each box was last found to be written in. An app doesn't say
 * what language its box is in, the way a web page does, so the Marks check
 * judges it by the words (English or a Language Pack), and Candidates then
 * lead with that language's words while the writer types there.
 */
const found = new Map<string, string>();
/** Boxes are forgotten oldest first past this many. */
const AT_MOST = 50;

const keyOf = (box: { app: string; title: string }) => `${box.app}\u0000${box.title}`;

/** Check `text` for Marks, and keep the language the check found for its box. */
export async function checkBox(box: { app: string; title: string }, text: string) {
  const result = await request("marks:check", { text, lang: undefined });
  remember(box, result.lang);
  return result;
}

export function remember(box: { app: string; title: string }, lang: string | null) {
  const key = keyOf(box);
  found.delete(key);
  if (!lang) return;
  found.set(key, lang);
  if (found.size > AT_MOST) found.delete(found.keys().next().value!);
}

/** The language last found in this box, if any: `words:analyze`'s `lang`. */
export const boxLang = (box: { app: string; title: string }): string | undefined => found.get(keyOf(box));
