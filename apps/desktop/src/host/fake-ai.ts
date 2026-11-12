import type { PebbleHost } from "@/lib/host";

/**
 * For testing on a machine with no AI connected (the Windows VM): built with
 * `VITE_PEBBLE_FAKE_AI=1`, the AI says it's ready and answers every request
 * with the same two Rewrites, so Charging, the Composer and writing back can be
 * tried end to end. Other builds leave this file out.
 */
export function fakeAi(host: PebbleHost): PebbleHost {
  return {
    ...host,
    request(type, args) {
      if (type === "ai:status") return Promise.resolve({ ready: true }) as never;
      return host.request(type, args);
    },
    rewrite(req, onEvent) {
      const rewrites = [`Rewritten: ${req.targetText}`, `Also: ${req.instruction ?? "plain"}`];
      const timer = setTimeout(() => onEvent({ type: "done", rewrites }), 300);
      return () => clearTimeout(timer);
    },
  };
}
