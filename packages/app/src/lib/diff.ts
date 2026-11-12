export interface DiffPart {
  text: string;
  /** True when this run of text is new compared with the original. */
  changed: boolean;
}

const tokenize = (text: string) => text.match(/\s+|[\p{L}\p{N}'’]+|[^\s\p{L}\p{N}]/gu) ?? [];

/**
 * Marks which parts of `next` differ from `original`, word by word (a longest
 * common subsequence). Deletions are not shown: only what a Rewrite adds or
 * changes is highlighted.
 */
export function diffWords(original: string, next: string): DiffPart[] {
  const a = tokenize(original).map((t) => t.replace(/’/g, "'"));
  const shown = tokenize(next);
  // Curly and straight apostrophes are the same word.
  const b = shown.map((t) => t.replace(/’/g, "'"));
  // Too big to be worth it: show the Rewrite plain.
  if (a.length * b.length > 1_500_000) return [{ text: next, changed: false }];

  const m = a.length;
  const n = b.length;
  const lcs = new Uint16Array((m + 1) * (n + 1));
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      lcs[i * (n + 1) + j] =
        a[i] === b[j]
          ? lcs[(i + 1) * (n + 1) + j + 1] + 1
          : Math.max(lcs[(i + 1) * (n + 1) + j], lcs[i * (n + 1) + j + 1]);
    }
  }

  const parts: DiffPart[] = [];
  const push = (text: string, changed: boolean) => {
    // Whitespace between two changed words reads as part of the change.
    const isSpace = /^\s+$/.test(text);
    const last = parts[parts.length - 1];
    if (last && (last.changed === changed || (isSpace && last.changed))) last.text += text;
    else parts.push({ text, changed: isSpace ? false : changed });
  };
  let i = 0;
  let j = 0;
  while (j < n) {
    if (i < m && a[i] === b[j]) {
      push(shown[j], false);
      i++;
      j++;
    } else if (i < m && lcs[(i + 1) * (n + 1) + j] >= lcs[i * (n + 1) + j + 1]) {
      i++;
    } else {
      push(shown[j], true);
      j++;
    }
  }
  // Trailing spaces glued onto a change belong outside it; a change that is only
  // punctuation (an added full stop) is too small to highlight.
  return parts.flatMap((p) => {
    if (p.changed && !/[\p{L}\p{N}]/u.test(p.text)) return [{ text: p.text, changed: false }];
    if (!p.changed) return [p];
    const split = p.text.match(/^(.*?)(\s*)$/s)!;
    return split[2]
      ? [
          { text: split[1], changed: true },
          { text: split[2], changed: false },
        ]
      : [p];
  });
}
