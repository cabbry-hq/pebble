/** A checker's Mark as the benchmark stores it (a flag), and back. */
import type { Mark } from "@/lib/marks/types";
import type { Flag } from "./types";

export const toFlag = (m: Mark): Flag => ({
  s: m.start, e: m.end, t: m.text, c: m.candidates.map((c) => c.word),
  ...(m.label ? { l: m.label } : {}), ...(m.message ? { m: m.message } : {}),
}); // prettier-ignore

export const fromFlag = (f: Flag): Mark => ({
  start: f.s, end: f.e, text: f.t, kind: "grammar", candidates: f.c.map((word) => ({ word, kind: "grammar" })),
  ...(f.l ? { label: f.l } : {}), ...(f.m ? { message: f.m } : {}),
}); // prettier-ignore
