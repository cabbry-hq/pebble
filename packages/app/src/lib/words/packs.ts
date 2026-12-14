import { SortedWordSet, WordEngine } from "./engine";

/**
 * Background only. A pack is two lists built from FrequencyWords (OpenSubtitles
 * 2018, CC BY-SA 4.0), downloaded once from jsDelivr at a pinned commit and
 * kept in Cache Storage (no storage quota to fight):
 * - ranked: the 50,000 most frequent words, offered as Candidates;
 * - known: every word seen at least MIN_COUNT times, never flagged.
 *
 * A pack whose full list didn't arrive uses its 50k list for both, and is
 * marked incomplete: loading it tries the full list again, later.
 */
const SOURCE =
  "https://cdn.jsdelivr.net/gh/hermitdave/FrequencyWords@525f9b560de45753a5ea01069454e72e9aa541c6/content/2018";
const CACHE = "pebble-words-v1";
/** Rarer than this in the full list, a "word" is as likely a typo in the subtitles. */
const MIN_COUNT = 3;
/** Words are letters (with their accents), and apostrophes inside. */
const WORD = /^[\p{L}\p{M}]+(?:'[\p{L}\p{M}]+)*$/u;

/** When to try an incomplete pack's full list again: soon after a dropped connection, rarely after a refusal. */
const RETRY_MS = { failed: 60 * 60_000, refused: 7 * 24 * 60 * 60_000 };

const key = (code: string, list: "ranked" | "known" | "incomplete") =>
  `https://pebble.invalid/words/${code}/${list}.txt`;

/** Why a pack's full list is missing, and since when. */
interface Incomplete {
  at: number;
  /**
   * The CDN answered and said no (some languages' full lists are too big for
   * it): not worth asking again soon. Otherwise the request failed on the way.
   */
  refused: boolean;
}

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

class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
  }
}

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new HttpError(res.status);
  return res.text();
}

const refusal = (error: unknown) =>
  error instanceof HttpError && error.status >= 400 && error.status < 500 && error.status !== 429;

/** Fetches a pack's full list into its known words. False (and the pack marked incomplete) when it didn't arrive. */
async function fetchFullList(code: string, cache: Cache): Promise<boolean> {
  let known: string[];
  try {
    known = parseFrequencyList(await fetchText(`${SOURCE}/${code}/${code}_full.txt`), MIN_COUNT);
  } catch (error) {
    const mark: Incomplete = { at: Date.now(), refused: refusal(error) };
    await cache.put(key(code, "incomplete"), new Response(JSON.stringify(mark)));
    return false;
  }
  await cache.put(key(code, "known"), new Response([...known].sort().join("\n")));
  await cache.delete(key(code, "incomplete"));
  return true;
}

/** Downloads and stores a pack. Throws a short reason on failure. */
export async function installPack(code: string): Promise<void> {
  let ranked: string[];
  try {
    ranked = parseFrequencyList(await fetchText(`${SOURCE}/${code}/${code}_50k.txt`));
  } catch {
    throw new Error("Couldn't download the word list. Check your connection and try again.");
  }
  const cache = await caches.open(CACHE);
  await cache.put(key(code, "ranked"), new Response(ranked.join("\n")));
  // Until the full list arrives, the 50k list does both jobs.
  if (!(await fetchFullList(code, cache))) {
    await cache.put(key(code, "known"), new Response([...ranked].sort().join("\n")));
  }
}

export async function removePack(code: string): Promise<void> {
  const cache = await caches.open(CACHE);
  await Promise.all((["ranked", "known", "incomplete"] as const).map((list) => cache.delete(key(code, list))));
}

const retrying = new Map<string, Promise<boolean>>();

/**
 * The engine for an installed pack, or null when it isn't on this device
 * (yet). An incomplete pack due another try fetches its full list in the
 * background, then calls `completed`: load it again to get the full engine.
 */
export async function loadPack(code: string, completed?: () => void): Promise<WordEngine | null> {
  const cache = await caches.open(CACHE);
  const [ranked, known, incomplete] = await Promise.all(
    (["ranked", "known", "incomplete"] as const).map((list) => cache.match(key(code, list))),
  );
  if (!ranked || !known) return null;
  if (incomplete) {
    const mark = (await incomplete.json()) as Incomplete;
    if (!retrying.has(code) && Date.now() - mark.at >= RETRY_MS[mark.refused ? "refused" : "failed"]) {
      // A full list runs to megabytes: one download at a time, however often the pack loads meanwhile.
      const retry = fetchFullList(code, cache).finally(() => retrying.delete(code));
      retrying.set(code, retry);
      void retry.then(
        (done) => done && completed?.(),
        () => {},
      );
    }
  }
  return new WordEngine((await ranked.text()).split("\n"), new SortedWordSet(await known.text()), { english: false });
}
