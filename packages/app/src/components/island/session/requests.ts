import { blank } from "@/lib/field/edit";
import { host } from "@/lib/host";
import { MAX_TARGET_CHARS, request, type RewriteEvent, type RewriteRequest } from "@/lib/messages";
import type { IslandState } from "../state";
import {
  anchorAtCaret,
  chooseStyle,
  islandState,
  setState,
  showMessage,
  stopStream,
  type IslandSession,
} from "./session";
import { TOO_LONG } from "./text";

/** Ask for Rewrites and stream them into the Island. */
export async function startRequest(s: IslandSession, req: RewriteRequest): Promise<void> {
  stopStream(s);
  if (req.targetText.length > MAX_TARGET_CHARS) {
    anchorAtCaret(s);
    showMessage(s, TOO_LONG(req.targetText.length), "error");
    return;
  }
  s.lastRequest = req;
  anchorAtCaret(s);
  setState(s, { kind: "generating", rewrites: [], original: req.targetText });
  // The writer may have hidden the Island or Charged again meanwhile: then nothing of this one shows.
  const live = () => s.lastRequest === req && islandState(s).kind === "generating";
  let status;
  try {
    status = await request("ai:status", null);
  } catch (error) {
    if (live()) showMessage(s, error instanceof Error ? error.message : String(error), "error");
    return;
  }
  if (!live()) return;
  if (!status.ready) {
    setState(s, { kind: "connect", reason: status.reason });
    return;
  }
  // This stream, while it's the current one: a later request or a hide stops it.
  // Current before the host is even asked, so an event the host reports at
  // once (an error before it returns) still lands, and a stop meanwhile holds.
  let hostStop: (() => void) | null = null;
  let stopped = false;
  const stop = () => {
    stopped = true;
    hostStop?.();
  };
  s.stopRewrites = stop;
  const current = () => s.stopRewrites === stop;
  const finish = () => {
    if (current()) s.stopRewrites = null;
  };
  const onEvent = (event: RewriteEvent) => {
    if (!current()) return;
    if (event.type === "partial") {
      setState(s, { kind: "generating", rewrites: event.rewrites, original: req.targetText });
    } else if (event.type === "done") {
      finish();
      if (!event.rewrites.length) showMessage(s, "The model returned nothing. Charge again.", "error");
      else setState(s, { kind: "rewrites", rewrites: event.rewrites, original: req.targetText, highlight: 0 });
    } else {
      finish();
      if (event.code === "not-configured" || event.code === "auth")
        setState(s, { kind: "connect", reason: event.message });
      else if (event.code !== "stopped" || islandState(s).kind === "generating") showMessage(s, event.message, "error");
    }
  };
  try {
    hostStop = host().rewrite(req, (event) => onEvent(event));
  } catch (error) {
    finish();
    showMessage(s, error instanceof Error ? error.message : String(error), "error");
    return;
  }
  if (stopped) hostStop();
}

/** Open the Composer: over Rewrites (`from`) it refines them; `draft` starts its Instruction. */
export function openComposer(s: IslandSession, from: IslandState | null, draft = ""): void {
  const f = s.field;
  if (!f) return;
  const length = s.target?.text.length ?? 0;
  if (from?.kind !== "rewrites" && length > MAX_TARGET_CHARS) {
    // Say so now, not after an Instruction has been typed.
    anchorAtCaret(s);
    showMessage(s, TOO_LONG(length), "error");
    return;
  }
  if (!s.restoreSelection) s.restoreSelection = f.saveSelection();
  s.refineFrom = from?.kind === "rewrites" ? from : null;
  // Refining keeps the Style those Rewrites came from.
  chooseStyle(s, s.refineFrom ? (s.lastRequest?.styleId ?? s.homeStyle) : s.homeStyle);
  anchorAtCaret(s);
  setState(s, {
    kind: "composer",
    refining: s.refineFrom?.rewrites ?? null,
    draft,
    writing: !s.refineFrom && blank(s.target?.text ?? ""),
  });
}
