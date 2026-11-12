import { SortedWordSet, WordEngine } from "./engine";

/**
 * Background only. A pack is two lists built from FrequencyWords (OpenSubtitles
 * 2018, CC BY-SA 4.0), downloaded once from jsDelivr at a pinned commit and
 * kept in Cache Storage (no storage quota to fight):
 * - ranked: the 50,000 most frequent words, offered as Candidates;
 * - known: every word seen at least MIN_COUNT times, never flagged.
 */
const SOURCE =
  "https://cdn.jsdelivr.net/gh/hermitdave/FrequencyWords@525f9b560de45753a5ea01069454e72e9aa541c6/content/2018";
const CACHE = "pebble-words-v1";
/** Rarer than this in the full list, a "word" is as likely a typo in the subtitles. */
const MIN_COUNT = 3;
/** Words are letters (with their accents), and apostrophes inside. */
const WORD = /^[\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)*$/u;

const key = (code: string, list: "ranked" | "known") => `https://pebble.invalid/words/${code}/${list}.txt`;

/** Turns a FrequencyWords file ("word count" per line) into clean lower-case words, most frequent first. */
export function parseFrequencyList(text: string, minCount = 0): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    const space = line.lastIndexOf(" ");
    if (space <= 0) continue;
    const count = Number(line.slice(space + 1));
    if (count < minCount) break; // sorted by count: the rest are rarer
    const word = line.slice(0, space).trim().toLowerCase().replace(/’/g, "'");
    if (word.length < 2 || !WORD.test(word) || seen.has(word)) continue;
    seen.add(word);
    out.push(word);
  }
  return out;
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

/** Downloads and stores a pack. Throws a short reason on failure. */
export async function installPack(code: string): Promise<void> {
  let ranked: string[];
  let known: string[];
  try {
    ranked = parseFrequencyList(await fetchText(`${SOURCE}/${code}/${code}_50k.txt`));
    // The full list is too big for the CDN in some languages; the 50k list then does both jobs.
    known = await fetchText(`${SOURCE}/${code}/${code}_full.txt`).then(
      (text) => parseFrequencyList(text, MIN_COUNT),
      () => ranked,
    );
  } catch {
    throw new Error("Couldn't download the word list. Check your connection and try again.");
  }
  const cache = await caches.open(CACHE);
  await cache.put(key(code, "ranked"), new Response(ranked.join("\n")));
  await cache.put(key(code, "known"), new Response([...known].sort().join("\n")));
}

export async function removePack(code: string): Promise<void> {
  const cache = await caches.open(CACHE);
  await Promise.all([cache.delete(key(code, "ranked")), cache.delete(key(code, "known"))]);
}

/** The engine for an installed pack, or null when it isn't on this device (yet). */
export async function loadPack(code: string): Promise<WordEngine | null> {
  const cache = await caches.open(CACHE);
  const [ranked, known] = await Promise.all([cache.match(key(code, "ranked")), cache.match(key(code, "known"))]);
  if (!ranked || !known) return null;
  return new WordEngine((await ranked.text()).split("\n"), new SortedWordSet(await known.text()), { english: false });
}
