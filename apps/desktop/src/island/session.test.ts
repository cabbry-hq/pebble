import { beforeEach, describe, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ calls: [] as string[] }));

vi.mock("~/native", async (actual) => ({
  ...(await actual<typeof import("~/native")>()),
  setIsland: () => Promise.resolve(),
  passKey: (key: { key: string }) => (native.calls.push(`pass ${key.key}`), Promise.resolve()),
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
});
