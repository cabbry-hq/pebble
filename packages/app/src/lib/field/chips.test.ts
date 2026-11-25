import { describe, expect, it } from "vitest";
import { partsAround, type Part } from "./chips";

const O = "￼";
/** `old` with `parts` written, the objects put back as `shown`. */
const apply = (old: string, parts: Part[]) =>
  [...parts].reverse().reduce((t, p) => t.slice(0, p.start) + p.text + t.slice(p.end), old);

describe("partsAround", () => {
  it("writes only the words that changed, on either side of a mention", () => {
    const old = `I seen ${O} yesterday, he were happy`;
    const parts = partsAround(old, ["Sam Lee"], "I saw Sam Lee yesterday, he was happy");
    expect(parts).toEqual([
      { start: 2, end: 6, text: "saw" },
      { start: 23, end: 27, text: "was" },
    ]);
    expect(apply(old, parts!)).toBe(`I saw ${O} yesterday, he was happy`);
  });

  it("leaves text that didn't change alone", () => {
    expect(partsAround(`Thanks ${O}!`, ["Ana"], "Thanks Ana!")).toEqual([]);
  });

  it("can't keep a mention the Rewrite dropped or moved behind another", () => {
    expect(partsAround(`Hi ${O} there`, ["Ana"], "Hello there")).toBeNull();
    expect(partsAround(`${O} and ${O}`, ["Ana", "Bo"], "Bo and Ana")).toBeNull();
  });

  it("deletes words by writing over the word beside them", () => {
    const old = `${O} really likes it`;
    const parts = partsAround(old, ["Ana"], "Ana likes it")!;
    expect(apply(old, parts)).toBe(`${O} likes it`);
    expect(parts.every((p) => p.text)).toBe(true);
  });

  it("writes into the gap when a word is added next to a mention", () => {
    const old = `${O} is here`;
    const parts = partsAround(old, ["Ana"], "Ana is already here")!;
    expect(apply(old, parts)).toBe(`${O} is already here`);
  });

  it("can't write a side the Rewrite emptied", () => {
    expect(partsAround(`Hi ${O}`, ["Ana"], "Ana")).toBeNull();
  });
});
