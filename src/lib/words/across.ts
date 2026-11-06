import type { Analysis, Candidate, WordEngine } from "./engine";

export interface LanguageEngine {
  code: string;
  engine: WordEngine;
}

const MAX_CANDIDATES = 6;
/** What a language that isn't the page's own adds after the first one's Candidates. */
const PER_OTHER = 2;

/**
 * One word against every language in use. Known in any of them, it's fine.
 * Otherwise the page's own language (or English) leads, and each other
 * language adds its best couple of Candidates.
 */
export function analyzeAcross(word: string, engines: LanguageEngine[], primary?: string): Analysis {
  if (engines.length === 1) return engines[0]!.engine.analyze(word);
  const ordered = [...engines].sort((a, b) => Number(b.code === primary) - Number(a.code === primary));
  const results = ordered.map(({ engine }) => engine.analyze(word));
  if (results.some((r) => !r.misspelled)) return { word, misspelled: false, candidates: [] };
  const seen = new Set<string>();
  const candidates: Candidate[] = [];
  const take = (list: Candidate[], n: number) => {
    for (const c of list) {
      if (candidates.length >= MAX_CANDIDATES || n <= 0) return;
      const k = c.word.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      candidates.push(c);
      n--;
    }
  };
  results.forEach((r, i) => take(r.candidates, i === 0 ? MAX_CANDIDATES - PER_OTHER : PER_OTHER));
  // Room left over (the lead had few ideas): fill from the rest in order.
  for (const r of results) take(r.candidates, MAX_CANDIDATES);
  return { word, misspelled: true, candidates };
}
