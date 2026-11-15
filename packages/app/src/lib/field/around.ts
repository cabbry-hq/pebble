import { rangeOf, readFieldText, type FieldText } from "@/lib/marks/text";
import { isChip, partsAround, shownText, type Part } from "./chips";
import { squash } from "./edit";
import { trailingSkip } from "./skip";

/** How the Field writes `text` over `range`, calling `then` once it has handed the write to the editor. */
export type WriteAt = (range: Range, text: string, then: (current: () => boolean) => void) => void;

const SETTLE_POLL_MS = 30;
/** How long one part may take to show before the rest is given up. */
const PART_MAX_MS = 900;

/** The box's text up to a quote or signature at its end (see ./skip.ts). */
const read = (host: HTMLElement): FieldText => readFieldText(host, trailingSkip(host) ?? undefined);

/**
 * Write a Rewrite of the whole box around its mentions and chips (see
 * ./chips.ts): only the words that changed, one part at a time from the end,
 * so the parts before keep their place, each once the editor shows the one
 * before it. False, with nothing written, when the box has no chip or the
 * Rewrite can't be split around them: then the whole box is written.
 */
export function writeAround(host: HTMLElement, text: string, writeAt: WriteAt, caretAt: (r: Range) => void): boolean {
  const ft = read(host);
  // Only for a chip: code or hidden text in the box is written over as before.
  if (!ft.objects?.some((o) => isChip(o) || (o instanceof HTMLElement && !o.isContentEditable))) return false;
  const parts = partsAround(ft.text, ft.objects.map(shownText), text);
  if (!parts?.length || parts.some((p) => !rangeOf(ft, p.start, p.end))) return false;
  const next = (i: number) => {
    const now = read(host);
    if (i < 0) {
      const end = parts[parts.length - 1];
      const caret = rangeOf(now, end.start + end.text.length, end.start + end.text.length);
      caret?.collapse(true);
      return caret && caretAt(caret);
    }
    const part = parts[i];
    const range = rangeOf(now, part.start, part.end);
    // The box changed under the write (the writer typed): stop rather than write in the wrong place.
    if (!range || now.text.slice(0, part.end) !== ft.text.slice(0, part.end)) return;
    writeAt(range, part.text, (current) => landed(host, now.text, part, current, () => next(i - 1)));
  };
  next(parts.length - 1);
  return true;
}

/** Call `then` once the box reads `before` with `part` written, unless another write took over. */
function landed(host: HTMLElement, before: string, part: Part, current: () => boolean, then: () => void) {
  const want = squash(before.slice(0, part.start) + part.text + before.slice(part.end));
  let waited = 0;
  const check = () => {
    if (!current()) return;
    if (squash(read(host).text) === want) return then();
    waited += SETTLE_POLL_MS;
    if (waited < PART_MAX_MS) setTimeout(check, SETTLE_POLL_MS);
  };
  setTimeout(check, SETTLE_POLL_MS);
}
