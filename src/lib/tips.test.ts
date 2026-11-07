import { describe, expect, it } from "vitest";
import type { TipLog } from "./storage";
import {
  AGAIN_AFTER_MS,
  bump,
  COOLDOWN_MS,
  GRACE_MS,
  keyOf,
  markDeclined,
  markShown,
  mayShow,
  packFor,
  repeatablePieces,
  siteStyleMoment,
  START,
  THRESHOLDS,
} from "./tips";
import { siteOf, sitePitch } from "./site-kinds";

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
    expect(siteOf("app.slack.com")).toEqual({ name: "Slack", kind: "chat" });
    expect(siteOf("www.linkedin.com")).toEqual({ name: "LinkedIn", kind: "sales" });
    expect(siteOf("acme.zendesk.com")).toEqual({ name: "Zendesk", kind: "support" });
    expect(siteOf("notslack.com")).toBeNull();
    expect(siteOf("example.com")).toBeNull();
  });

  it("offers a Style per site across two voices, or on a site used heavily", () => {
    const log = (counts: Record<string, number>): TipLog => ({ ...empty, counts: { [START]: T0, ...counts } });
    // Slack alone, twice: nothing to set it against yet.
    expect(siteStyleMoment(log({ "rw:app.slack.com": 2 }), "app.slack.com")).toBeNull();
    // Slack and Gmail: casual against polished.
    const both = siteStyleMoment(log({ "rw:app.slack.com": 2, "rw:mail.google.com": 1 }), "app.slack.com");
    expect(both).toEqual({ here: { name: "Slack", kind: "chat" }, other: { name: "Gmail", kind: "email" } });
    expect(sitePitch(both!.here, both!.other).body).toBe(
      "Rewrites on Slack can stay casual while Gmail stays polished. Set once, no switching.",
    );
    // Gmail and LinkedIn sound alike: one Style already serves both.
    expect(siteStyleMoment(log({ "rw:mail.google.com": 3, "rw:www.linkedin.com": 3 }), "mail.google.com")).toBeNull();
    // Two Slack workspaces are the same site, not a contrast.
    expect(siteStyleMoment(log({ "rw:a.slack.com": 3, "rw:b.slack.com": 3 }), "a.slack.com")).toBeNull();
    // A support desk all day, with nothing else: heavy use is reason enough.
    const desk = siteStyleMoment(log({ "rw:acme.zendesk.com": THRESHOLDS.rewritesOneSite }), "acme.zendesk.com");
    expect(desk).toEqual({ here: { name: "Zendesk", kind: "support" }, other: null });
    expect(sitePitch(desk!.here).body).toBe(
      "Rewrites on Zendesk can sound warm and helpful, and stay as they are everywhere else.",
    );
    // Sites Pebble doesn't know never get it.
    expect(siteStyleMoment(log({ "rw:example.com": 9 }), "example.com")).toBeNull();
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
