import { describe, expect, it } from "vitest";
import { pageHost, setTabHost, siteRule } from "./index";

describe("siteRule", () => {
  it("turns off in Google Slides", () => {
    expect(siteRule("https://docs.google.com/presentation/d/abc/edit")?.off).toBe(true);
  });
  it("reads a Google Docs document as a Field of its own, and leaves its typing box alone", () => {
    const rule = siteRule("https://docs.google.com/document/d/abc/edit");
    expect(rule?.off).toBeFalsy();
    expect(rule?.field).toBeTypeOf("function");
    const inFrame = (name: string) =>
      ({
        ownerDocument: { defaultView: { frameElement: { classList: { contains: (c: string) => c === name } } } },
      }) as unknown as HTMLElement;
    expect(rule?.ignore?.(inFrame("docs-texteventtarget-iframe"))).toBe(true);
    expect(rule?.ignore?.(inFrame("other"))).toBe(false);
    expect(rule?.ignore?.({ ownerDocument: { defaultView: { frameElement: null } } } as unknown as HTMLElement)).toBe(
      false,
    );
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
  it("stays off typing tests, exams, password managers, code playgrounds and office suites", () => {
    for (const href of [
      "https://monkeytype.com/",
      "https://play.typeracer.com/",
      "https://englishtest.duolingo.com/test",
      "https://vault.bitwarden.com/#/vault",
      "https://codepen.io/pen/",
      "https://word.cloud.microsoft/",
      "https://drive.google.com/drive/my-drive",
    ])
      expect([href, siteRule(href)?.off]).toEqual([href, true]);
  });
  it("leaves look-alike hosts and the sites around them on", () => {
    for (const href of ["https://notmonkeytype.com/", "https://www.duolingo.com/learn", "https://outlook.office.com/"])
      expect([href, siteRule(href)?.off ?? false]).toEqual([href, false]);
  });
  it("skips the quote and signature in Gmail and Outlook replies", () => {
    expect(siteRule("https://mail.google.com/mail/u/0/")?.skip).toContain(".gmail_quote");
    expect(siteRule("https://outlook.office.com/mail/")?.skip).toContain("#Signature");
    expect(siteRule("https://outlook.live.com/mail/0/")?.skip).toContain("#appendonsend");
  });
  it("has no rule for ordinary sites", () => {
    expect(siteRule("https://docs.google.com/")).toBeNull();
  });
});

describe("pageHost", () => {
  it("is the tab's host once a frame is told it, whatever the frame's own address", () => {
    setTabHost("news.example.com");
    try {
      expect(pageHost()).toBe("news.example.com");
    } finally {
      setTabHost(null);
    }
  });
});
