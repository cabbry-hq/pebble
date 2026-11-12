import { describe, expect, it } from "vitest";
import { siteRule } from "./index";

describe("siteRule", () => {
  it("turns off in Google Docs and Slides", () => {
    expect(siteRule("https://docs.google.com/document/d/abc/edit")?.off).toBe(true);
    expect(siteRule("https://docs.google.com/presentation/d/abc/edit")?.off).toBe(true);
  });
  it("leaves Tab and Esc to Google Sheets", () => {
    const rule = siteRule("https://docs.google.com/spreadsheets/d/abc/edit");
    expect(rule?.off).toBeFalsy();
    expect(rule?.noKeys).toBe(true);
  });
  it("ignores Figma's hidden canvas text box but not its other fields", () => {
    const rule = siteRule("https://www.figma.com/design/abc/Untitled");
    const hidden = { classList: { contains: (c: string) => c === "focus-target" } } as unknown as HTMLElement;
    const comment = { classList: { contains: () => false } } as unknown as HTMLElement;
    expect(rule?.ignore?.(hidden)).toBe(true);
    expect(rule?.ignore?.(comment)).toBe(false);
  });
  it("turns off in Word on the web's editing frame", () => {
    expect(siteRule("https://word-edit.officeapps.live.com/we/wordeditorframe.aspx?ui=en-US")?.off).toBe(true);
  });
  it("has no rule for ordinary sites", () => {
    expect(siteRule("https://mail.google.com/mail/u/0/")).toBeNull();
    expect(siteRule("https://docs.google.com/")).toBeNull();
  });
});
