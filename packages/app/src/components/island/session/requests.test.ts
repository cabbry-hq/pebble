import { describe, expect, it, vi } from "vitest";
import type { RewriteEvent, RewriteRequest } from "@/lib/messages";
import type { IslandState } from "../state";
import { startRequest } from "./requests";
import type { IslandSession } from "./session";

const mocks = vi.hoisted(() => ({
  request: vi.fn<(type: string, payload: unknown) => Promise<unknown>>(),
  rewrite: vi.fn<(req: RewriteRequest, cb: (event: RewriteEvent) => void) => () => void>(),
  showMessage: vi.fn<(s: unknown, text: string, tone: "error" | "info") => void>(),
}));

type Fake = { state: IslandState; lastRequest: RewriteRequest | null; stopRewrites: (() => void) | null };

vi.mock("@/lib/messages", () => ({ MAX_TARGET_CHARS: 8000, request: mocks.request }));
vi.mock("@/lib/host", () => ({ host: () => ({ rewrite: mocks.rewrite }) }));
vi.mock("./text", () => ({ TOO_LONG: () => "Too long" }));
vi.mock("./session", () => ({
  anchorAtCaret: () => {},
  chooseStyle: () => {},
  islandState: (s: Fake) => s.state,
  setState: (s: Fake, next: IslandState) => void (s.state = next),
  showMessage: (s: Fake, text: string, tone: "error" | "info") => {
    mocks.showMessage(s, text, tone);
    s.state = { kind: "message", text, tone };
  },
  stopStream: (s: Fake) => {
    const stop = s.stopRewrites;
    s.stopRewrites = null;
    stop?.();
  },
}));

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
}

const session = (): Fake => ({ state: { kind: "hidden" }, lastRequest: null, stopRewrites: null });
const req = (targetText: string): RewriteRequest => ({ targetText });

describe("startRequest: an ai:status error (R4)", () => {
  it("doesn't show once the Island hid", async () => {
    const s = session();
    const status = deferred<unknown>();
    mocks.showMessage.mockClear();
    mocks.request.mockReturnValueOnce(status.promise);
    const started = startRequest(s as unknown as IslandSession, req("hello"));
    expect(s.state.kind).toBe("generating");
    s.state = { kind: "hidden" };
    status.reject(new Error("offline"));
    await started;
    expect(mocks.showMessage).not.toHaveBeenCalled();
    expect(s.state.kind).toBe("hidden");
  });

  it("doesn't show over a newer request's Rewrites", async () => {
    const s = session();
    const first = deferred<unknown>();
    mocks.showMessage.mockClear();
    mocks.request.mockReturnValueOnce(first.promise).mockReturnValueOnce(new Promise(() => {}));
    const started = startRequest(s as unknown as IslandSession, req("hello"));
    void startRequest(s as unknown as IslandSession, req("again"));
    first.reject(new Error("offline"));
    await started;
    expect(mocks.showMessage).not.toHaveBeenCalled();
    expect(s.state).toMatchObject({ kind: "generating", original: "again" });
  });

  it("shows while the Rewrites are still on their way", async () => {
    const s = session();
    mocks.showMessage.mockClear();
    mocks.request.mockRejectedValueOnce(new Error("offline"));
    await startRequest(s as unknown as IslandSession, req("hello"));
    expect(mocks.showMessage).toHaveBeenCalledWith(s, "offline", "error");
  });
});
