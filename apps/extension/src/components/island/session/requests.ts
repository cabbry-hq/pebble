import { browser } from "#imports";
import { MAX_TARGET_CHARS, request, REWRITE_PORT, type RewriteEvent, type RewriteRequest } from "@/lib/messages";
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
  let status;
  try {
    status = await request("ai:status", null);
  } catch (error) {
    showMessage(s, error instanceof Error ? error.message : String(error), "error");
    return;
  }
  if (s.lastRequest !== req || islandState(s).kind !== "generating") return;
  if (!status.ready) {
    setState(s, { kind: "connect", reason: status.reason });
    return;
  }
  let p: ReturnType<typeof browser.runtime.connect>;
  try {
    p = browser.runtime.connect({ name: REWRITE_PORT });
  } catch {
    showMessage(s, "The extension was updated. Reload this page to use it.", "error");
    return;
  }
  s.port = p;
  p.onMessage.addListener((event: RewriteEvent) => {
    if (s.port !== p) return;
    if (event.type === "partial") {
      setState(s, { kind: "generating", rewrites: event.rewrites, original: req.targetText });
    } else if (event.type === "done") {
      s.port = null;
      p.disconnect();
      if (!event.rewrites.length) showMessage(s, "The model returned nothing. Charge again.", "error");
      else setState(s, { kind: "rewrites", rewrites: event.rewrites, original: req.targetText, highlight: 0 });
    } else {
      s.port = null;
      p.disconnect();
      if (event.code === "not-configured" || event.code === "auth")
        setState(s, { kind: "connect", reason: event.message });
      else showMessage(s, event.message, "error");
    }
  });
  p.onDisconnect.addListener(() => {
    if (s.port !== p) return;
    s.port = null;
    if (islandState(s).kind === "generating") showMessage(s, "The request stopped. Charge again.", "error");
  });
  // A chrome.runtime.Port, not window.postMessage: it has no target origin.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  p.postMessage(req);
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
    writing: !s.refineFrom && !s.target?.text.trim(),
  });
}
