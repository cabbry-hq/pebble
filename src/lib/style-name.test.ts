import { describe, expect, it } from "vitest";
import { clean } from "./backup";
import { fitStyleName, STYLE_NAME_MAX } from "./style-name";

describe("fitStyleName", () => {
  it("leaves a name that fits alone", () => {
    expect(fitStyleName("Professional")).toBe("Professional");
    expect(fitStyleName("x".repeat(STYLE_NAME_MAX))).toBe("x".repeat(STYLE_NAME_MAX));
  });

  it("cuts a long name to the limit, without a trailing space", () => {
    const name = fitStyleName("Formal English for the Manchester client, British spelling");
    expect(name).toBe("Formal English for the Mancheste");
    expect(name.length).toBeLessThanOrEqual(STYLE_NAME_MAX);
    expect(fitStyleName(`${"a".repeat(31)} and more`)).toBe("a".repeat(31));
  });

  it("never splits an emoji or a letter from its marks", () => {
    const family = "👨‍👩‍👧";
    const name = fitStyleName(`${"a".repeat(28)}${family}${family}`);
    expect(name).toBe("a".repeat(28));
    expect(fitStyleName(`${"a".repeat(30)}ক্ষ্মb`)).toBe("a".repeat(30));
  });
});

describe("clean, on Styles", () => {
  const style = (name: string) => ({ id: name.slice(0, 8) || "blank", name, prompt: "Fix it." });

  it("shortens a long name instead of dropping every Style", () => {
    const long = style("Formal English for the Manchester client, British spelling");
    const out = clean({ styles: [style("Default"), long] });
    expect(out.styles).toEqual([style("Default"), { ...long, name: "Formal English for the Mancheste" }]);
  });

  it("still leaves out Styles that aren't Styles", () => {
    expect(clean({ styles: [{ id: "a", name: 3, prompt: "" }] }).styles).toBeUndefined();
  });
});
