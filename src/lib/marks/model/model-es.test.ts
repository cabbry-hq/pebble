import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, test } from "vitest";
import { ModelChecker } from "./checker";
import { SpanishReader, type SpanishLabels } from "./decode-es";
import { nodeRun } from "./test-run";
import { Unigram } from "./unigram";

const dir = "public/grammar/es";
const labels = JSON.parse(readFileSync(`${dir}/labels.json`, "utf8")) as SpanishLabels;
const vocab = JSON.parse(readFileSync(`${dir}/vocab.json`, "utf8")) as [string, number][];
const sp = labels.special_ids;
const tok = new Unigram(vocab, { unk: labels.unk_id, bos: sp["<s>"], eos: sp["</s>"] }, labels.max_len);

describe("Unigram", () => {
  test("pieces keep their source spans, without the word-start mark", () => {
    const text = "¿Tú sabes  dónde?";
    const { ids, offsets } = tok.encode(text);
    expect(ids[0]).toBe(sp["<s>"]);
    expect(ids.at(-1)).toBe(sp["</s>"]);
    const spans = offsets.slice(1, -1).map(([s, e]) => text.slice(s, e));
    expect(spans.join("")).toBe("¿Túsabesdónde?");
    expect(spans.every((s) => s.length > 0 && !s.includes(" "))).toBe(true);
  });
});

describe("the Spanish model", () => {
  let checker: ModelChecker;
  beforeAll(async () => {
    checker = new ModelChecker(tok, new SpanishReader(labels), await nodeRun("es"), "es");
  });

  const fixes = async (text: string) =>
    (await checker.marks(text)).map((m) => [text.slice(m.start, m.end), m.candidates[0].word, m.label]);

  test.each([
    // With its subject named, "llego" can only be a missing accent; "Ayer llego…" alone
    // could be "I arrive", whose fix is "llegué", so the model leaves it.
    ["Mi madre llego tarde ayer.", "llego", "llegó", "Accent"],
    ["Compramos los casas del pueblo.", "los", "las", "Gender or number"],
    ["No entiendo porque lo hizo.", "porque", "por qué", "Wrong word"],
    ["¿Tu sabes dónde está la estación?", "Tu", "Tú", "Wrong word"],
    ["Los niños juega en el parque.", "juega", "juegan", "Verb form"],
    ["Hay que ir haber si llueve.", "haber", "a ver", "Wrong word"],
  ])("%s", async (text, wrong, right, label) => {
    expect(await fixes(text)).toEqual([[wrong, right, label]]);
  });

  test.each([
    "Ella llegó tarde porque había mucho tráfico.",
    "Las casas del pueblo son blancas.",
    "Tú sabes que te quiero.",
    "Mañana voy a ver a mi abuela.",
  ])("leaves alone: %s", async (text) => {
    expect(await fixes(text)).toEqual([]);
  });

  test("finds slips at their place in the whole text", async () => {
    const text = "Mis amigos y yo fuimos al cine. Mi madre llego tarde ayer.";
    const [m] = await checker.marks(text);
    expect(text.slice(m.start, m.end)).toBe("llego");
  });
});
