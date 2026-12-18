import { TOO_LONG } from "@/components/island/session/text";
import { host } from "@/lib/host";
import { MAX_TARGET_CHARS, request, type RewriteEvent, type RewriteRequest } from "@/lib/messages";
import type { Kept } from "./kept";
import type { RewritesHost } from "./rewrites-host";

export const say = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Ask for Rewrites and stream them in: onto the Island, or into the kept
 * Rewrite while the writer is away. One at a time: a new request, or `stop`,
 * ends the last one's stream.
 */
export function createStream(h: RewritesHost, kept: Kept) {
  let lastRequest: RewriteRequest | null = null;
  let stopStream: (() => void) | null = null;

  const stop = () => {
    const s = stopStream;
    stopStream = null;
    s?.();
  };

  async function start(req: RewriteRequest) {
    stop();
    kept.drop();
    const fail = (text: string) => kept.show({ kind: "message", text, tone: "error" });
    if (req.targetText.length > MAX_TARGET_CHARS) {
      h.anchorAtCaret();
      return h.message(TOO_LONG(), "error");
    }
    lastRequest = req;
    h.anchorAtCaret();
    h.store.set({ state: { kind: "generating", rewrites: [], original: req.targetText } });
    // The writer may have hidden the Island or Charged again meanwhile: then nothing of this one shows.
    const live = () => lastRequest === req && kept.state().kind === "generating";
    let status;
    try {
      status = await request("ai:status", null);
    } catch (error) {
      return live() ? fail(say(error)) : undefined;
    }
    if (!live()) return;
    if (!status.ready) return kept.show({ kind: "connect", reason: status.reason });
    let ended = false;
    const mine = () => !ended && lastRequest === req;
    const onEvent = (event: RewriteEvent) => {
      if (!mine()) return;
      if (event.type === "partial")
        return kept.show({ kind: "generating", rewrites: event.rewrites, original: req.targetText });
      ended = true;
      stopStream = null;
      if (event.type === "done") {
        if (!event.rewrites.length) fail("The model returned nothing. Charge again.");
        else kept.show({ kind: "rewrites", rewrites: event.rewrites, original: req.targetText, highlight: 0 });
      } else if (event.code === "not-configured" || event.code === "auth") {
        kept.show({ kind: "connect", reason: event.message });
      } else if (event.code !== "stopped") {
        fail(event.message);
      }
    };
    try {
      const hostStop = host().rewrite(req, onEvent);
      stopStream = () => {
        ended = true;
        hostStop();
      };
      if (ended) stopStream = null;
    } catch (error) {
      fail(say(error));
    }
  }

  return { start, stop, lastRequest: () => lastRequest };
}
