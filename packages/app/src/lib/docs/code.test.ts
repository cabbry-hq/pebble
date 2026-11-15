import { describe, expect, it } from "vitest";
import { blankCode, inCode } from "./code";

// As Docs hands it over: a paragraph, then a code block holding one line.
const doc = "\u0003A fnuction here.\n\nfnuction teh() {}\n\nAfter teh block.\n";

describe("Docs code blocks", () => {
  it("blank the code, offset for offset, and leave the prose", () => {
    const blank = blankCode(doc);
    expect(blank).toHaveLength(doc.length);
    expect(blank).toContain("A fnuction here.");
    expect(blank).toContain("After teh block.");
    expect(blank).not.toContain("fnuction teh");
    expect(blank.split("\n")).toHaveLength(doc.split("\n").length);
  });

  it("know when an offset is inside one", () => {
    expect(inCode(doc, doc.indexOf("teh()") + 3)).toBe(true);
    expect(inCode(doc, doc.indexOf("fnuction here") + 3)).toBe(false);
    expect(inCode(doc, doc.indexOf("After") + 3)).toBe(false);
  });

  it("leave a document without one as it is", () => {
    expect(blankCode("\u0003Plain teh.\n")).toBe("\u0003Plain teh.\n");
  });
});
