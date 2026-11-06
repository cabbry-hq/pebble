import type { Snippet } from "@/lib/storage";

/** The character that starts a Snippet name while typing: `;sig`. */
export const SNIPPET_MARK = ";";

/** A Snippet name: letters and digits, as typed after the mark. */
export const TRIGGER = /^[\p{L}\p{N}]{1,24}$/u;

/** Snippets whose name starts with what's typed after the mark, exact match first. */
export function matchSnippets(typed: string, all: Snippet[]): Snippet[] {
  const q = typed.toLowerCase();
  if (!q) return [];
  return all
    .filter((s) => s.trigger.startsWith(q))
    .sort((a, b) => Number(b.trigger === q) - Number(a.trigger === q) || a.trigger.length - b.trigger.length)
    .slice(0, 6);
}

/** One line of a Snippet, short enough for a Candidate. */
export function preview(text: string, max = 28): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
}

/** A name for new text: its first word, letters only, made unique. */
export function suggestTrigger(text: string, taken: string[]): string {
  const email = text.match(/^[^@\s]+@/);
  const base =
    (email ? "mail" : (text.toLowerCase().match(/[\p{L}\p{N}]+/u)?.[0] ?? "snip")).slice(0, 8) || "snip";
  let name = base;
  for (let n = 2; taken.includes(name); n++) name = `${base}${n}`;
  return name;
}
