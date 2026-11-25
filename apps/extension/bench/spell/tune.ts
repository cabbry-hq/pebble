/**
 * Searches the Correction weights (packages/app/src/lib/words/weights.ts) on the dev half
 * of the spelling sets, one weight at a time, and prints the best it found.
 * Copy them into weights.ts by hand, then report with score.ts on the test half.
 *
 *   node --experimental-transform-types --no-warnings --import ./bench/spell/register.mjs bench/spell/tune.ts [--rounds 2]
 */
import { rebuildCosts } from "../../../../packages/app/src/lib/words/distance.ts";
import { WEIGHTS } from "../../../../packages/app/src/lib/words/weights.ts";
import { loadSets } from "./data.ts";
import { newEngine, score, type Report } from "./score.ts";

const GRID: Partial<Record<keyof typeof WEIGHTS, number[]>> = {
  edit: [2.4, 2.8, 3.2, 3.6, 4, 4.5],
  sound: [0, 0.8, 1.6, 2.4, 3.2],
  firstLetter: [0, 0.3, 0.6, 1, 1.5],
  rare: [-10.5, -11, -11.5, -12, -13, -14],
  rareEdits: [0.5, 1, 1.5],
  far: [1.5, 2.5, 3.5],
  farRatio: [0.5, 0.6, 0.7],
  split: [-2, -1, 0, 1, 2],
  splitRank: [3000, 5000, 10000, 20000, 40000],
  splitShortRank: [100, 300, 1000, 3000],
  neighbour: [0.5, 0.6, 0.7, 0.8, 1],
};
/** What one point of false offers costs against one point of accuracy. */
const FALSE_OFFER_COST = 0.25;
const MAIN = ["qspell", "wiki-fix", "wiki-list"];

/** Mean over the main sets of (top-1 + top-4) / 2, less the false offers. */
function objective(r: Report): number {
  const acc = MAIN.map((s) => {
    const a = r.sets[s].all;
    return (a.top1 + a.top4) / 2 / a.n;
  });
  return acc.reduce((x, y) => x + y, 0) / acc.length - (FALSE_OFFER_COST * r.falseOffers.offered) / r.falseOffers.n;
}

const argv = process.argv.slice(2);
const rounds = Number(argv[argv.indexOf("--rounds") + 1] || 2);
const sets = Object.fromEntries(Object.entries(loadSets()).filter(([name]) => MAIN.includes(name)));
const engine = await newEngine();
const evaluate = () => {
  rebuildCosts();
  return objective(score(engine, sets, "dev"));
};

let best = evaluate();
console.log(`start ${best.toFixed(4)}`, JSON.stringify(WEIGHTS));
for (let round = 0; round < rounds; round++) {
  let moved = false;
  for (const [key, values] of Object.entries(GRID) as [keyof typeof WEIGHTS, number[]][]) {
    const was = WEIGHTS[key];
    let pick = was;
    for (const v of values) {
      if (v === was) continue;
      WEIGHTS[key] = v;
      const got = evaluate();
      if (got > best + 1e-4) {
        best = got;
        pick = v;
      }
    }
    WEIGHTS[key] = pick;
    if (pick !== was) moved = true;
    console.log(`round ${round + 1} ${key}=${pick} → ${best.toFixed(4)}`);
  }
  if (!moved) break;
}
rebuildCosts();
console.log("best", JSON.stringify(WEIGHTS));
