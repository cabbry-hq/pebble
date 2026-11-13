import fs from "node:fs";
import { ctx, profile, server } from "./harness.mjs";

// End-to-end check of the built extension in Playwright's Chromium.
//   pnpm build && pnpm e2e [words] [ai] [pages] [docs]
// "ai" signs in with your local Codex login (~/.codex/auth.json) inside a
// throwaway profile, and makes real requests on your ChatGPT plan.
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
  "marks-steady",
  "marks-review",
  "modal",
  "wrap",
  "onboarding",
  "editors",
  "docs",
]) {
  await import(`./steps/${group}.mjs`);
}

await ctx.close();
server.close();
fs.rmSync(profile, { recursive: true, force: true });
