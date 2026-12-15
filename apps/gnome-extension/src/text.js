// Offsets in the text around the caret: GNOME counts code points, the app
// (and JavaScript strings) UTF-16 units.

/** GNOME reports offsets in code points; the app counts UTF-16 units, as JavaScript strings do. */
export function utf16(text, count) {
  let units = 0;
  let seen = 0;
  for (const ch of text) {
    if (seen === count) break;
    units += ch.length;
    seen++;
  }
  return units;
}

/** The UTF-16 offset `units` in `text`, in code points, for GNOME. */
export function points(text, units) {
  return Array.from(text.slice(0, units)).length;
}
