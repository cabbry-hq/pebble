import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ calls: [] as string[], passed: Promise.resolve() }));

vi.mock("~/native", async (actual) => ({
  ...(await actual<typeof import("~/native")>()),
  setIsland: () => Promise.resolve(),
  passKey: (key: { key: string }) => (native.calls.push(`pass ${key.key}`), native.passed),
  composeCancel: () => (native.calls.push("cancel"), Promise.resolve()),
}));

// The Marks draw into the overlay's page, which a test hasn't got.
vi.mock("./marks", () => ({
  createMarks: () => ({ onField() {}, at: () => null, visible: () => false, setActive() {}, ignore() {} }),
}));

const { createDesktopSession } = await import("./session");

describe("a key the Island kept but can't use", () => {
  beforeEach(() => {
    native.calls = [];
    native.passed = Promise.resolve();
  });

  it("ends the keeping a letter started, after the letter goes back", async () => {
    // The Connect note keeps keys at the Rewrites level, where a letter starts keeping keys for a Composer.
    const session = createDesktopSession();
    session.store.set({ state: { kind: "connect", reason: "Connect a model" } });
    session.onKey({ key: "text", text: "h" });
    await vi.waitFor(() => expect(native.calls).toEqual(["pass text", "cancel"]));
  });

  it("goes back alone when it started nothing", async () => {
    const session = createDesktopSession();
    session.store.set({ state: { kind: "connect", reason: "Connect a model" } });
    session.onKey({ key: "tab", shift: false });
    await new Promise((r) => setTimeout(r, 10));
    expect(native.calls).toEqual(["pass tab"]);
  });

  it("leaves a Composer that is opening its keys", async () => {
    const session = createDesktopSession();
    session.store.set({ state: { kind: "composer", refining: null, draft: "", writing: false } });
    session.onKey({ key: "text", text: "h" });
    await new Promise((r) => setTimeout(r, 10));
    expect(native.calls).toEqual(["pass text"]);
  });

  it("leaves a Composer that opened while the letter went back its keys", async () => {
    let passed!: () => void;
    native.passed = new Promise((r) => (passed = r));
    const session = createDesktopSession();
    session.store.set({ state: { kind: "connect", reason: "Connect a model" } });
    session.onKey({ key: "text", text: "h" });
    session.store.set({ state: { kind: "composer", refining: null, draft: "", writing: false } });
    passed();
    await new Promise((r) => setTimeout(r, 10));
    expect(native.calls).toEqual(["pass text"]);
  });
});
