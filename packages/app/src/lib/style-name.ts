/** The longest a Style's name can be: what the Styles page lets you type, and what a backup or sync is shortened to. */
export const STYLE_NAME_MAX = 32;

/**
 * `name` cut to STYLE_NAME_MAX, between characters a reader sees as one (an
 * emoji or a letter with its marks stays whole), so a name from a backup or
 * another device fits the Island like one typed here.
 */
export function fitStyleName(name: string): string {
  if (name.length <= STYLE_NAME_MAX) return name;
  let out = "";
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: "grapheme" }).segment(name)) {
    if (out.length + segment.length > STYLE_NAME_MAX) break;
    out += segment;
  }
  return out.trimEnd();
}
