import type { AiStatus } from "@/lib/messages";
import * as settings from "@/lib/storage";

/** The settings that decide whether Rewrites can run. */
export interface AiSettings {
  provider: settings.Provider;
  chatgptCredentials: settings.ChatgptCredentials | null;
  chatgptModel: string;
  openrouterKey: string | null;
  openrouterModel: string | null;
}

/**
 * Whether Rewrites can run, and what's missing if not. Pure, so a settings
 * page can derive it during render from values it already holds, with no
 * round trip to the background (and no "Checking…" frame).
 */
export function statusFrom(s: AiSettings): AiStatus {
  const { provider } = s;
  if (provider === "chatgpt") {
    if (!s.chatgptCredentials) return { ready: false, provider, reason: "Sign in with ChatGPT" };
    return { ready: true, provider, model: s.chatgptModel };
  }
  if (!s.openrouterKey) return { ready: false, provider, reason: "Add an OpenRouter key" };
  if (!s.openrouterModel) return { ready: false, provider, reason: "Pick an OpenRouter model" };
  return { ready: true, provider, model: s.openrouterModel };
}

export async function aiStatus(): Promise<AiStatus> {
  const [provider, chatgptCredentials, chatgptModel, openrouterKey, openrouterModel] = await Promise.all([
    settings.provider.getValue(),
    settings.chatgptCredentials.getValue(),
    settings.chatgptModel.getValue(),
    settings.openrouterKey.getValue(),
    settings.openrouterModel.getValue(),
  ]);
  return statusFrom({ provider, chatgptCredentials, chatgptModel, openrouterKey, openrouterModel });
}
