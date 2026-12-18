import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TargetText } from "@/lib/field/field";
import type { IslandState } from "../state";
import { applyRewrite } from "./apply-rewrite";
import type { IslandSession } from "./session";

const mocks = vi.hoisted(() => ({
  showMessage: vi.fn<(s: unknown, text: string, tone: "error" | "info") => void>(),
  hide: vi.fn<(s: unknown) => void>(),
}));

type Fake = { state: IslandState; target: TargetText | null; field: object; applied: null; store: object };

vi.mock("../tips", () => ({ tipSignal: () => {} }));
vi.mock("./session", () => ({
  hide: (s: Fake) => {
    mocks.hide(s);
    s.state = { kind: "hidden" };
  },
  islandState: (s: Fake) => s.state,
  pinAnchorToField: () => {},
  setState: (s: Fake, next: IslandState) => void (s.state = next),
  showMessage: (s: Fake, text: string, tone: "error" | "info") => {
    mocks.showMessage(s, text, tone);
    s.state = { kind: "message", text, tone };
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const target = (text: string) => ({ text }) as unknown as TargetText;

describe("applyRewrite: a copy that settles after the Island moved on (R5)", () => {
  let s: Fake;
  let copy: ReturnType<typeof deferred<void>>;

  beforeEach(() => {
    mocks.showMessage.mockClear();
    mocks.hide.mockClear();
    copy = deferred<void>();
    vi.stubGlobal("navigator", { clipboard: { writeText: () => copy.promise } });
    s = {
      state: { kind: "rewrites", rewrites: ["Hi", "Hey"], original: "hello", highlight: 0 },
      target: target("hello"),
      field: {},
      applied: null,
      store: { getState: () => ({ prefs: { writingMode: "copy", closeAfter: ["copy", "insert", "replace"] } }) },
    };
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  /** The writer closes the Island and opens a Composer for another target while it copies. */
  function moveOn() {
    s.state = { kind: "composer", refining: null, draft: "", writing: false };
    s.target = target("other");
  }

  it("leaves the newer Composer and its target alone once copied", async () => {
    const applied = applyRewrite(s as unknown as IslandSession, 0);
    const newer = (moveOn(), s.target);
    copy.resolve();
    await applied;
    expect(s.target).toBe(newer);
    expect(s.state.kind).toBe("composer");
    expect(mocks.showMessage).not.toHaveBeenCalled();
    expect(mocks.hide).not.toHaveBeenCalled();
  });

  it("leaves them alone when the copy is refused", async () => {
    const applied = applyRewrite(s as unknown as IslandSession, 0);
    const newer = (moveOn(), s.target);
    copy.reject(new Error("denied"));
    expect(await applied).toBe(false);
    expect(s.target).toBe(newer);
    expect(s.state.kind).toBe("composer");
    expect(mocks.showMessage).not.toHaveBeenCalled();
  });

  it("says it copied while the list is still up", async () => {
    const applied = applyRewrite(s as unknown as IslandSession, 0);
    copy.resolve();
    expect(await applied).toBe(true);
    expect(s.target).toBeNull();
    expect(mocks.showMessage).toHaveBeenCalledWith(s, "Copied to the clipboard", "info");
  });
});
