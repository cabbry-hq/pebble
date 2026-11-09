import { describe, expect, it } from "vitest";
import { type Draft, markSent, settle } from "./use-draft";

const same = Object.is;
/** What the field shows, given its draft and what's stored. */
const shown = (draft: Draft<string>, stored: string) => settle(draft, stored, same)?.value ?? stored;

describe("a field's draft", () => {
  it("shows what was typed while the save waits for the pause", () => {
    const typing: Draft<string> = { value: "Twitter X", sent: false };
    expect(shown(typing, "Twitter")).toBe("Twitter X");
  });

  it("keeps showing it after the save went out, until storage has it", () => {
    // The save left; storage hasn't reported it back yet.
    const sent = markSent({ value: "Twitter X", sent: false }, "Twitter X");
    expect(sent).toEqual({ value: "Twitter X", sent: true });
    expect(shown(sent, "Twitter")).toBe("Twitter X");
    // It has: the draft goes, and the field shows the stored value, the same text.
    expect(settle(sent, "Twitter X", same)).toBeNull();
  });

  it("isn't dropped by an older save coming back", () => {
    const sent: Draft<string> = { value: "Twitter X is", sent: true };
    expect(settle(sent, "Twitter X", same)).toBe(sent);
  });

  it("isn't dropped before its save went out, even when storage already matches", () => {
    // Typed a letter and deleted it again: still waiting for the pause.
    const typing: Draft<string> = { value: "Twitter", sent: false };
    expect(settle(typing, "Twitter", same)).toBe(typing);
  });

  it("stays a fresh draft when typing went on while a save was out", () => {
    const newer: Draft<string> = { value: "Twitter X!", sent: false };
    expect(markSent(newer, "Twitter X")).toBe(newer);
  });

  it("compares objects with the field's own test", () => {
    const style = { id: "tw", name: "Twitter X", prompt: "Short" };
    const sameStyle = (a: typeof style, b: typeof style) => a.name === b.name && a.prompt === b.prompt;
    const sent: Draft<typeof style> = { value: style, sent: true };
    expect(settle(sent, { ...style }, sameStyle)).toBeNull();
    expect(settle(sent, { ...style, name: "Twitter" }, sameStyle)).toBe(sent);
  });

  it("leaves no draft alone", () => {
    expect(settle(null, "Twitter", same)).toBeNull();
    expect(markSent(null, "Twitter")).toBeNull();
  });
});
