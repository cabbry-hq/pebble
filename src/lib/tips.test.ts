import { describe, expect, it } from "vitest";
import type { TipLog } from "./storage";
import {
  AGAIN_AFTER_MS,
  bump,
  chatSite,
  COOLDOWN_MS,
  GRACE_MS,
  keyOf,
  markDeclined,
  markShown,
  mayShow,
  packFor,
  repeatablePieces,
  START,
} from "./tips";

const empty: TipLog = { shown: {}, declined: {}, counts: {} };
const T0 = 1_700_000_000_000;
const started = (at = T0): TipLog => ({ ...empty, counts: { [START]: at } });

describe("mayShow", () => {
  it("waits out the first day", () => {
    expect(mayShow(empty, "snippet", T0)).toBe(false);
    expect(mayShow(started(), "snippet", T0 + GRACE_MS - 1)).toBe(false);
    expect(mayShow(started(), "snippet", T0 + GRACE_MS)).toBe(true);
  });

  it("keeps Tips days apart, whichever was shown", () => {
    const now = T0 + GRACE_MS;
    const log = markShown(started(), "language", now);
    expect(mayShow(log, "snippet", now + COOLDOWN_MS - 1)).toBe(false);
    expect(mayShow(log, "snippet", now + COOLDOWN_MS)).toBe(true);
  });

  it("shows a Tip taken up only once", () => {
    const now = T0 + GRACE_MS;
    const log = markShown(started(), "snippet", now);
    expect(mayShow(log, "snippet", now + 365 * 86_400_000)).toBe(false);
  });

  it("brings a Tip turned down back once, much later", () => {
    const now = T0 + GRACE_MS;
    let log = markDeclined(markShown(started(), "snippet", now), "snippet");
    expect(mayShow(log, "snippet", now + COOLDOWN_MS)).toBe(false);
    expect(mayShow(log, "snippet", now + AGAIN_AFTER_MS)).toBe(true);
    log = markDeclined(markShown(log, "snippet", now + AGAIN_AFTER_MS), "snippet");
    expect(mayShow(log, "snippet", now + 10 * AGAIN_AFTER_MS)).toBe(false);
  });
});

describe("bump", () => {
  it("counts, and starts the clock once", () => {
    const a = bump(empty, "x", T0);
    const b = bump(a.log, "x", T0 + 5);
    expect([a.count, b.count]).toEqual([1, 2]);
    expect(b.log.counts[START]).toBe(T0);
  });

  it("keeps the most recently used counters", () => {
    let log = empty;
    for (let i = 0; i < 405; i++) log = bump(log, `k${i}`, T0).log;
    log = bump(log, "k10", T0).log;
    expect(Object.keys(log.counts)).toHaveLength(401);
    expect(log.counts.k0).toBeUndefined();
    expect(log.counts.k10).toBe(2);
    expect(log.counts[START]).toBe(T0);
  });
});

describe("triggers", () => {
  it("knows chat and work sites by name", () => {
    expect(chatSite("app.slack.com")).toBe("Slack");
    expect(chatSite("www.linkedin.com")).toBe("LinkedIn");
    expect(chatSite("notslack.com")).toBeNull();
    expect(chatSite("example.com")).toBeNull();
  });

  it("finds emails and long lines, not short ones", () => {
    const text = "Hi Sam,\nMail: Inj@Example.com\nBest regards from the whole support team at Pebble\nok";
    expect(repeatablePieces(text)).toEqual([
      "inj@example.com",
      "Best regards from the whole support team at Pebble",
    ]);
    expect(repeatablePieces("short line\nanother")).toEqual([]);
  });

  it("maps a page's lang to a pack, never English", () => {
    expect(packFor("es-ES")).toBe("es");
    expect(packFor("pt-BR")).toBe("pt_br");
    expect(packFor("pt-PT")).toBe("pt");
    expect(packFor("nb")).toBe("no");
    expect(packFor("en-GB")).toBeNull();
    expect(packFor("ja")).toBeNull();
    expect(packFor(undefined)).toBeNull();
  });

  it("keys text without keeping it", () => {
    expect(keyOf("hello")).toBe(keyOf("hello"));
    expect(keyOf("hello")).not.toBe(keyOf("hellp"));
    expect(keyOf("a@b.co")).not.toContain("@");
  });
});
