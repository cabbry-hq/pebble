import { useEffect, useState } from "react";
import { request, type ModelOption } from "@/lib/messages";
import type * as settings from "@/lib/storage";

/** The provider's models, from wherever the engines run (cached there for ten minutes). */
export function useModels(provider: settings.Provider): {
  models: ModelOption[] | null;
  error: string | null;
  retry: () => void;
} {
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    request("models:list", { provider })
      .then((m) => live && setModels(m))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [provider, attempt]);
  return { models, error, retry: () => setAttempt((a) => a + 1) };
}
