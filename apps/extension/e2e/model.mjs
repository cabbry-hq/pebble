import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { ROOT, log, sw } from "./harness.mjs";

// The live model the AI steps ask. With OPEN_ROUTER_KEY (the shell's, or
// apps/extension/.env.local's), OpenRouter: OPEN_ROUTER_MODEL at OPEN_ROUTER_EFFORT,
// the app's own defaults when unset. Without it, the local Codex login
// (~/.codex/auth.json) on your ChatGPT plan. Either goes into the throwaway
// profile's storage when a step asks for it; nothing is built into the extension.

// .env.local, not .env: .env ships in the Firefox sources zip (see wxt.config.ts).
const envFile = path.join(ROOT, ".env.local");
const fromFile = fs.existsSync(envFile) ? parseEnv(fs.readFileSync(envFile, "utf8")) : {};
// The shell wins, even empty: `OPEN_ROUTER_KEY= pnpm e2e ai` runs on the Codex login.
const env = (name) => (name in process.env ? process.env[name] : fromFile[name]) || undefined;

const openrouter = env("OPEN_ROUTER_KEY") && {
  openrouterKey: env("OPEN_ROUTER_KEY"),
  openrouterModel: env("OPEN_ROUTER_MODEL") ?? "openai/gpt-6-luna",
  openrouterEffort: env("OPEN_ROUTER_EFFORT") ?? "low",
};
const CODEX_AUTH = path.join(os.homedir(), ".codex/auth.json");

/** What the AI steps ask, for the log, or null when neither is set up. */
export const liveModel = openrouter
  ? `OpenRouter ${openrouter.openrouterModel} (${openrouter.openrouterEffort})`
  : fs.existsSync(CODEX_AUTH)
    ? "ChatGPT (Codex login)"
    : null;

let told = false;

/** Points the extension at the live model, with `extra` settings set alongside. */
export async function useLiveModel(extra = {}) {
  if (!liveModel)
    throw new Error("No live model: set OPEN_ROUTER_KEY in apps/extension/.env.local, or sign in to Codex.");
  if (!told) log("live model:", liveModel);
  told = true;
  if (openrouter) {
    await sw.evaluate((s) => chrome.storage.local.set(s), { provider: "openrouter", ...openrouter, ...extra });
    return;
  }
  const t = JSON.parse(fs.readFileSync(CODEX_AUTH, "utf8")).tokens;
  const chatgptCredentials = {
    accessToken: t.access_token,
    refreshToken: t.refresh_token,
    idToken: t.id_token,
    accountId: t.account_id,
  };
  await sw.evaluate((s) => chrome.storage.local.set(s), { provider: "chatgpt", chatgptCredentials, ...extra });
}
