import { browser } from "#imports";
import type { Handlers, Requests } from "@/lib/messages";
import type { Reply } from "./chrome-host";

type Envelope = { [K in keyof Requests]: { type: K; args: Requests[K]["args"] } }[keyof Requests];

/** Background side: route each request to its handler (sendResponse + `return true` keeps it async). */
export function handleRequests(handlers: Handlers) {
  browser.runtime.onMessage.addListener((message: Envelope, _sender, sendResponse) => {
    const handler = handlers[message?.type] as ((args: unknown) => unknown) | undefined;
    if (!handler) return false;
    Promise.resolve()
      .then(() => handler(message.args))
      .then(
        (result) => sendResponse({ ok: true, result } satisfies Reply),
        (error: unknown) =>
          sendResponse({
            ok: false,
            error: error instanceof Error ? error.message : String(error),
          } satisfies Reply),
      );
    return true;
  });
}
