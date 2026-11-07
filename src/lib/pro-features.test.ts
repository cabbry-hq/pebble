import { describe, expect, it } from "vitest";
import { clean, describeBackup, makeBackup, parseBackup } from "./backup";
import { matchSnippets, preview, suggestTrigger } from "./snippets";
import { split, storedBytes } from "./sync-chunks";
import { analyzeAcross } from "./words/across";
import { SortedWordSet, WordEngine } from "./words/engine";
import { packForLang } from "./words/languages";
import { parseFrequencyList } from "./words/packs";

const french = () => {
  const words = ["je", "pas", "est", "homme", "être", "très", "école", "maison", "aujourd", "hui"];
  return new WordEngine(words, new SortedWordSet([...words].sort().join("\n")), { english: false });
};
const english = () => {
  const words = ["the", "house", "school", "very", "man"];
  return new WordEngine(words, new SortedWordSet([...words].sort().join("\n")));
};

describe("parseFrequencyList", () => {
  it("keeps clean lower-case words in order, stopping under the count", () => {
    const text = "Est 900\nje 800\n123 700\nl'homme 600\n- 500\nécole 4\nrare 2\n";
    expect(parseFrequencyList(text, 3)).toEqual(["est", "je", "l'homme", "école"]);
  });
});

describe("other languages", () => {
  it("knows accented words and French elision", () => {
    const fr = french();
    expect(fr.analyze("école").misspelled).toBe(false);
    expect(fr.analyze("l'homme").misspelled).toBe(false);
    expect(fr.analyze("qu'il").misspelled).toBe(false);
  });
  it("treats a missing accent as a small slip", () => {
    expect(french().analyze("ecole").candidates[0]?.word).toBe("école");
    expect(french().analyze("Tres").candidates[0]?.word).toBe("Très");
  });
});

describe("analyzeAcross", () => {
  const engines = () => [
    { code: "en", engine: english() },
    { code: "fr", engine: french() },
  ];
  it("accepts a word any language knows", () => {
    expect(analyzeAcross("maison", engines(), "en").misspelled).toBe(false);
    expect(analyzeAcross("house", engines(), "fr").misspelled).toBe(false);
  });
  it("lets the page's language lead", () => {
    expect(analyzeAcross("maisn", engines(), "fr").candidates[0]?.word).toBe("maison");
    expect(analyzeAcross("hous", engines(), "en").candidates[0]?.word).toBe("house");
  });
});

describe("packForLang", () => {
  it("maps page languages onto installed packs", () => {
    expect(packForLang("fr-CA", ["fr"])).toBe("fr");
    expect(packForLang("pt-BR", ["pt", "pt_br"])).toBe("pt_br");
    expect(packForLang("nb", ["no"])).toBe("no");
    expect(packForLang("de", ["fr"])).toBeUndefined();
  });
});

describe("snippets", () => {
  const all = [
    { id: "1", trigger: "sig", text: "Best,\nInjamul" },
    { id: "2", trigger: "signoff", text: "Cheers" },
    { id: "3", trigger: "addr", text: "12 Main St" },
  ];
  it("matches by name prefix, exact first", () => {
    expect(matchSnippets("sig", all).map((s) => s.trigger)).toEqual(["sig", "signoff"]);
    expect(matchSnippets("x", all)).toEqual([]);
  });
  it("previews on one line", () => {
    expect(preview("Best,\nInjamul")).toBe("Best, Injamul");
    expect(preview("a".repeat(40), 10)).toBe("aaaaaaaaa…");
  });
  it("suggests a free name", () => {
    expect(suggestTrigger("me@example.com", [])).toBe("mail");
    expect(suggestTrigger("Thanks so much", ["thanks"])).toBe("thanks2");
  });
});

describe("backup", () => {
  it("round-trips only the portable settings", () => {
    const file = makeBackup({ personalWords: ["Injamul"], snippets: [], chatgptCredentials: { accessToken: "x" } });
    expect(Object.keys(file.data)).toEqual(["personalWords", "snippets"]);
    expect(parseBackup(JSON.stringify(file)).data.personalWords).toEqual(["Injamul"]);
    expect(describeBackup(file)).toBe("1 word and your settings");
  });
  it("refuses other files", () => {
    expect(() => parseBackup("{}")).toThrow("isn't a Pebble backup");
    expect(() => parseBackup("not json")).toThrow("isn't a Pebble backup");
    expect(() => parseBackup(JSON.stringify({ app: "pebble", version: 2, data: {} }))).toThrow("newer Pebble");
  });
});

describe("restore and sync data", () => {
  it("keeps only settings with the right shape", () => {
    const data = clean({
      styles: "broken",
      snippets: [{ id: "a", trigger: "mail2", text: "x" }],
      theme: "neon",
      chargeMs: 800,
      languages: ["es", "xx"],
    });
    expect(Object.keys(data)).toEqual(["snippets", "chargeMs"]);
    expect(() => parseBackup(JSON.stringify({ app: "pebble", version: 1, data: { styles: "broken" } }))).not.toThrow();
    expect(parseBackup(JSON.stringify({ app: "pebble", version: 1, data: { styles: "broken" } })).data).toEqual({});
  });
  it("cuts sync chunks by stored bytes, not characters", () => {
    const text = JSON.stringify({ snippets: [{ text: "漢".repeat(3000) + "😀".repeat(500) }] });
    const parts = split(text, 7000);
    expect(parts.join("")).toBe(text);
    for (const [i, p] of parts.entries()) expect(storedBytes(`pebble.sync.${i}`, p)).toBeLessThanOrEqual(8192);
  });
});
