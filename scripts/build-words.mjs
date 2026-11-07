#!/usr/bin/env node
// Builds the bundled English word lists the Candidate engine reads.
//
//   node scripts/build-words.mjs [path/to/en_50k.txt]
//
// Inputs
// - Word frequencies: hermitdave/FrequencyWords `en_50k.txt` (OpenSubtitles
//   2018, CC BY-SA 4.0). Downloaded when no path is given.
// - Spelling: the `word-list` package (MIT), a SCOWL-derived English list.
//
// Outputs (public/words/)
// - ranked.txt  Words that may be offered as Candidates, most frequent first.
//               Only real dictionary words, so slang and swearing from the
//               subtitles never show up as a suggestion.
// - known.txt   Extra words that are spelled correctly but are never offered
//               (rare dictionary words, names, abbreviations), sorted for
//               binary search.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const FREQ_URL =
  "https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/en/en_50k.txt";

/** Rare short dictionary words are far more often typos ("wat", "wen", "sed"). */
const SHORT = 4;
/** A short dictionary word counts as known only when it is at least this common. */
const SHORT_MAX_RANK = 9000;
/** Non-dictionary words this common (names, "ok", "tv") are not flagged. */
const NON_DICT_MAX_RANK = 10000;

const freqText = process.argv[2]
  ? fs.readFileSync(process.argv[2], "utf8")
  : await (await fetch(FREQ_URL)).text();

const dict = new Set(
  fs
    .readFileSync(path.join(root, "node_modules/word-list/words.txt"), "utf8")
    .split("\n")
    .filter((w) => /^[a-z]{2,24}$/.test(w)),
);

const ranked = [];
const rankedSet = new Set();
const known = new Set();
let rank = 0;
for (const line of freqText.split("\n")) {
  const word = line.split(" ")[0]?.trim();
  if (!word || !/^[a-z]+$/.test(word)) continue;
  rank++;
  if (word === "i" || word === "a") {
    ranked.push(word);
    rankedSet.add(word);
    continue;
  }
  if (word.length < 2) continue;
  if (dict.has(word)) {
    if (word.length <= SHORT && rank > SHORT_MAX_RANK) continue;
    ranked.push(word);
    rankedSet.add(word);
  } else if (rank <= NON_DICT_MAX_RANK) {
    known.add(word);
  }
}
for (const word of dict) {
  if (word.length > SHORT && !rankedSet.has(word)) known.add(word);
}

const outDir = path.join(root, "public/words");
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, "ranked.txt"), ranked.join("\n"));
fs.writeFileSync(path.join(outDir, "known.txt"), [...known].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join("\n"));
fs.writeFileSync(
  path.join(outDir, "NOTICE.txt"),
  [
    "Word frequencies: FrequencyWords by Hermit Dave (https://github.com/hermitdave/FrequencyWords),",
    "derived from OpenSubtitles 2018, licensed CC BY-SA 4.0. ranked.txt is an adaptation of it.",
    "Spelling list: word-list by Sindre Sorhus (MIT), derived from SCOWL.",
    "",
  ].join("\n"),
);
console.log(`ranked: ${ranked.length} words, known: ${known.size} words`);
