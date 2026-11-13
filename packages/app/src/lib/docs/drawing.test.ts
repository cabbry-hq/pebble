import { describe, expect, it } from "vitest";
import { indexAt, linesOf, place, sectionAt, spanBoxes, type Measure, type Run } from "./drawing";

/** Every letter 10 wide: positions are easy to read. */
const measure: Measure = (_font, text) => text.length * 10;

/** A piece of a line, 20 high, at line `row` of paragraph `para`. */
function run(text: string, para: number, row: number, left = 0, body = true): Run {
  return { text, font: "16px Arial", left, top: row * 20, width: text.length * 10, height: 20, para, body };
}

const at = (text: string, runs: Run[], caret?: Parameters<typeof place>[2]) =>
  place(text, runs, caret).map((r) => [r.text, r.at, r.length]);

describe("place", () => {
  it("finds a wrapped paragraph's lines, whose spaces at the wrap Docs doesn't draw", () => {
    const text = "\u0003One two three\nFour\n";
    expect(at(text, [run("One two", 0, 0), run("three", 0, 1), run("Four", 1, 2)])).toEqual([
      ["One two", 1, 7],
      ["three", 9, 5],
      ["Four", 15, 4],
    ]);
  });

  it("finds the pieces of a line that changes font", () => {
    const text = "\u0003Some bold text\n";
    expect(at(text, [run("Some ", 0, 0), run("bold", 0, 0, 50), run(" text", 0, 0, 90)])).toEqual([
      ["Some ", 1, 5],
      ["bold", 6, 4],
      [" text", 10, 5],
    ]);
  });

  it("starts in the middle of the text when Docs has only drawn a later page", () => {
    const text = "\u0003Same line\nSame line\nA line like no other\nSame line\n";
    // Neither the document's first words nor the caret say where: the line that's there once does.
    expect(at(text, [run("line", 1, 0), run("A line like no other", 2, 1), run("Same line", 3, 2)])).toEqual([
      ["line", 16, 4],
      ["A line like no other", 21, 20],
      ["Same line", 42, 9],
    ]);
  });

  it("goes by the caret where the same line is there more than once", () => {
    const text = "\u0003Same line\nSame line\nSame line\n";
    const runs = [run("Same line", 0, 0), run("Same line", 1, 1)];
    // The caret is after "Same" in the second piece drawn, which is the document's third line.
    expect(at(text, runs, { offset: 25, run: 1, index: 4 })).toEqual([
      ["Same line", 11, 9],
      ["Same line", 21, 9],
    ]);
    // Measured one letter off: still the same place.
    expect(at(text, runs, { offset: 25, run: 1, index: 5 })[1]).toEqual(["Same line", 21, 9]);
  });

  it("keeps the start of a line Docs hasn't redrawn since the last keys", () => {
    // Typed at a line's end: the piece drawn is the line's start.
    expect(at("\u0003I have nolij of\nNext\n", [run("I have no", 0, 0), run("Next", 1, 1)])).toEqual([
      ["I have no", 1, 9],
      ["Next", 17, 4],
    ]);
    // Typed in its middle: only what comes before the new letters is still in place.
    const runs = [run("Title", 0, 0), run("One two", 1, 1), run("Next line", 2, 2)];
    expect(at("\u0003Title\nOne and two\nNext line\n", runs)).toEqual([
      ["Title", 1, 5],
      ["One two", 7, 4],
      ["Next line", 19, 9],
    ]);
  });

  it("leaves out what Docs draws but the text doesn't hold", () => {
    const text = "\u0003First item\nSecond item\n";
    expect(
      at(text, [run("1.", 0, 0), run("First item", 0, 0, 40), run("2.", 1, 1), run("Second item", 1, 1, 40)]),
    ).toEqual([
      ["First item", 1, 10],
      ["Second item", 12, 11],
    ]);
  });

  it("finds a header after the body, though the page draws it first", () => {
    const text = "\u0003Body text\n\u0003Page header\n";
    expect(at(text, [run("Page header", 0, 0, 0, false), run("Body text", 1, 2)])).toEqual([
      ["Page header", 12, 11],
      ["Body text", 1, 9],
    ]);
  });

  it("reads a no-break space as a space", () => {
    expect(at("\u0003A b c\n", [run("A b c", 0, 0)])).toEqual([["A b c", 1, 5]]);
  });

  it("places nothing when no piece is certain", () => {
    expect(at("\u0003Other words\n", [run("Not there", 0, 0)])).toEqual([]);
  });
});

describe("spanBoxes", () => {
  const text = "\u0003One two three\nSome bold text\n";
  const lines = linesOf(
    place(text, [
      run("One two", 0, 0),
      run("three", 0, 1),
      run("Some ", 1, 2),
      run("bold", 1, 2, 50),
      run(" text", 1, 2, 90),
    ]),
  );

  it("groups the pieces into lines", () => {
    expect(lines.map((l) => l.runs.map((r) => r.text))).toEqual([["One two"], ["three"], ["Some ", "bold", " text"]]);
  });

  it("boxes a word inside a piece", () => {
    // "two" is the text's 5 to 8.
    expect(spanBoxes(lines, [{ start: 5, end: 8 }], measure)).toEqual([[{ left: 40, top: 0, width: 30, height: 20 }]]);
  });

  it("gives a span one box per line, and one box across a change of font", () => {
    const [wrapped, mixed] = spanBoxes(
      lines,
      [
        { start: 5, end: 14 },
        { start: 17, end: 27 },
      ],
      measure,
    );
    expect(wrapped).toEqual([
      { left: 40, top: 0, width: 30, height: 20 },
      { left: 0, top: 20, width: 50, height: 20 },
    ]);
    // "me bold te"
    expect(mixed).toEqual([{ left: 20, top: 40, width: 100, height: 20 }]);
  });

  it("has no box for text Docs hasn't drawn", () => {
    expect(spanBoxes(lines, [{ start: 200, end: 210 }], measure)).toEqual([[]]);
  });
});

describe("indexAt", () => {
  it("is the gap between letters nearest a point", () => {
    const r = run("abcdef", 0, 0);
    expect(indexAt(r, 0, measure)).toBe(0);
    expect(indexAt(r, 24, measure)).toBe(2);
    expect(indexAt(r, 26, measure)).toBe(3);
    expect(indexAt(r, 500, measure)).toBe(6);
  });
});

describe("sectionAt", () => {
  const text = "\u0003Body text\n\u0003Page header\n";

  it("is the body for a caret anywhere in it, its end included", () => {
    expect(sectionAt(text, 1)).toEqual({ start: 1, end: 11 });
    expect(sectionAt(text, 10)).toEqual({ start: 1, end: 11 });
  });

  it("is the header for a caret in the header", () => {
    expect(sectionAt(text, 12)).toEqual({ start: 12, end: 24 });
    expect(sectionAt(text, 23)).toEqual({ start: 12, end: 24 });
  });

  it("is the whole text of a document with only a body", () => {
    expect(sectionAt("\u0003Body\n", 3)).toEqual({ start: 1, end: 6 });
  });
});
