import fs from "node:fs";
import { ctx, profile, server } from "./harness.mjs";

// End-to-end check of the built extension in Playwright's Chromium.
//   pnpm build && pnpm e2e [words] [ai] [pages]
// "ai" and the other Rewrites steps make real requests inside a throwaway profile:
// on OpenRouter with OPEN_ROUTER_KEY in .env.local, else on your Codex login (see e2e/model.mjs).
// Screenshots land in .output/e2e/.
//
// Step groups live in e2e/steps/, run in this order; each step runs when named or when none is.

// One at a time: imported together, their top-level awaits would interleave.
for (const group of [
  "fields",
  "connect",
  "rewrites",
  "swap",
  "charge",
  "page-look",
  "styles",
  "drafts",
  "popup-tips",
  "popup-styles",
  "marks",
  "marks-stale",
  "marks-moved",
  "marks-steady",
  "marks-review",
  "marks-enter",
  "modal",
  "wrap",
  "onboarding",
  "editors",
  "quirks-fields",
  "quirks-marks",
  "quirks-covers",
  "quirks-writes",
  "quirks-frames",
  "quirks-keys",
  "quirks-hosts",
  "quirks-shadow",
  "orphaned",
  "quirks-esc",
  "quirks-cross-frames",
  "sync",
]) {
  await import(`./steps/${group}.mjs`);
}

await ctx.close();
server.close();
fs.rmSync(profile, { recursive: true, force: true });
