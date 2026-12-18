import { emitTo, listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Requests } from "@/lib/messages";

type RequestType = keyof Requests;

/**
 * Requests only the Island's window may run. Each window loads its own copy
 * of the sync engine, and only the Island's runs exchanges (`startSync`): a
 * "Sync now" or "Forget" from Settings goes there, to wait its turn behind any
 * exchange under way rather than race it.
 */
export const IN_ISLAND: ReadonlySet<RequestType> = new Set(["sync:now", "sync:forget"]);

const ASK = "pebble:island-ask";
const ANSWER = "pebble:island-answer";
/** Long past any exchange that's going well: an Island that never answers (reloading, say) doesn't leave Settings waiting forever. */
const WAIT_MS = 120_000;

interface Ask {
  id: string;
  from: string;
  type: RequestType;
  args: unknown;
}
type Answer = { id: string; ok: true; value: unknown } | { id: string; ok: false; error: string };

/** Runs `type` in the Island's window and returns its answer. */
export async function inIsland(type: RequestType, args: unknown): Promise<unknown> {
  const id = crypto.randomUUID();
  let settle!: { resolve: (value: unknown) => void; reject: (error: Error) => void };
  const answered = new Promise<unknown>((resolve, reject) => (settle = { resolve, reject }));
  // An answer that fails before it's awaited is still awaited below: not an unhandled rejection.
  answered.catch(() => {});
  // Listening before asking, so the answer can't come first.
  const unlisten = await listen<Answer>(ANSWER, ({ payload }) => {
    if (payload.id !== id) return;
    if (payload.ok) settle.resolve(payload.value);
    else settle.reject(new Error(payload.error));
  });
  const timer = setTimeout(() => settle.reject(new Error("Pebble didn't answer. Try again.")), WAIT_MS);
  try {
    await emitTo("island", ASK, { id, from: getCurrentWindow().label, type, args } satisfies Ask);
    return await answered;
  } finally {
    clearTimeout(timer);
    unlisten();
  }
}

/** In the Island's window: answers the other windows' requests with `run`. */
export function answerForIsland(run: (type: RequestType, args: unknown) => Promise<unknown>) {
  void listen<Ask>(ASK, async ({ payload: { id, from, type, args } }) => {
    if (!IN_ISLAND.has(type)) return;
    let answer: Answer;
    try {
      answer = { id, ok: true, value: await run(type, args) };
    } catch (error) {
      answer = { id, ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    // Settings may have closed meanwhile.
    await emitTo(from, ANSWER, answer).catch(() => {});
  }).catch((error: unknown) => console.warn("Pebble: no answering for the other windows:", error));
}
