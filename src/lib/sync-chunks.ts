const encoder = new TextEncoder();

/** What a character costs once chrome.storage.sync stores it: UTF-8 bytes, escaped as JSON. */
const cost = (ch: string) => encoder.encode(JSON.stringify(ch)).length - 2;

/** An item's size as sync counts it against its quota: the key plus the JSON value. */
export const storedBytes = (key: string, value: unknown) => key.length + encoder.encode(JSON.stringify(value)).length;

/** Cuts text into parts of at most `limit` stored bytes each, never inside a character. */
export function split(text: string, limit: number): string[] {
  const parts: string[] = [];
  let part = "";
  let bytes = 0;
  for (const ch of text) {
    const c = cost(ch);
    if (bytes + c > limit && part) {
      parts.push(part);
      part = "";
      bytes = 0;
    }
    part += ch;
    bytes += c;
  }
  parts.push(part);
  return parts;
}
