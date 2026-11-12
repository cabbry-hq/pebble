import type { AiStatus } from "@/lib/messages";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { statusFrom } from "./status";

/**
 * The AI status, derived from storage as it changes. `null` only until the
 * first reads land (a few milliseconds of local storage, not a message to a
 * service worker that may be asleep).
 */
export function useAiStatus(): AiStatus | null {
  const [provider] = useStored(settings.provider);
  const [chatgptCredentials] = useStored(settings.chatgptCredentials);
  const [chatgptModel] = useStored(settings.chatgptModel);
  const [openrouterKey] = useStored(settings.openrouterKey);
  const [openrouterModel] = useStored(settings.openrouterModel);
  if (provider === undefined) return null;
  if (provider === "chatgpt") {
    if (chatgptCredentials === undefined || chatgptModel === undefined) return null;
  } else if (openrouterKey === undefined || openrouterModel === undefined) {
    return null;
  }
  return statusFrom({
    provider,
    chatgptCredentials: chatgptCredentials ?? null,
    chatgptModel: chatgptModel ?? "",
    openrouterKey: openrouterKey ?? null,
    openrouterModel: openrouterModel ?? null,
  });
}
