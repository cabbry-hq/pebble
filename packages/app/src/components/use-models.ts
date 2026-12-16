import { useEffect, useState } from "react";
import { request, type ModelOption } from "@/lib/messages";
import type * as settings from "@/lib/storage";

/** Lists change rarely: one this old is still shown, and a fresh one asked for behind it. */
const FRESH_MS = 24 * 60 * 60_000;

interface Kept {
  at: number;
  models: ModelOption[];
}

/** The last list each provider gave, kept between visits and windows. */
const seen = new Map<settings.Provider, Kept>();
const keyOf = (provider: settings.Provider) => `pebble.models.${provider}`;

function remembered(provider: settings.Provider): Kept | null {
  const kept = seen.get(provider);
  if (kept) return kept;
  try {
    const stored = JSON.parse(localStorage.getItem(keyOf(provider)) ?? "null") as Kept | null;
    if (!stored || typeof stored.at !== "number" || !Array.isArray(stored.models) || stored.models.length === 0)
      return null;
    seen.set(provider, stored);
    return stored;
  } catch {
    return null;
  }
}

function remember(provider: settings.Provider, models: ModelOption[]) {
  const kept = { at: Date.now(), models };
  seen.set(provider, kept);
  try {
    localStorage.setItem(keyOf(provider), JSON.stringify(kept));
  } catch {
    // Full or blocked: the list stays for this window only.
  }
}

/**
 * The provider's models. The last list shows at once; once it's a day old a
 * fresh one is asked for behind it, so a visit never starts at "Loading
 * models…". A failed refresh keeps the last list; the error shows only when
 * there's none.
 */
export function useModels(provider: settings.Provider): {
  models: ModelOption[] | null;
  error: string | null;
  retry: () => void;
} {
  const [models, setModels] = useState<ModelOption[] | null>(() => remembered(provider)?.models ?? null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    const kept = remembered(provider);
    setError(null);
    setModels(kept?.models ?? null);
    if (kept && Date.now() - kept.at < FRESH_MS) return;
    request("models:list", { provider })
      .then((fresh) => {
        remember(provider, fresh);
        if (live) setModels(fresh);
      })
      .catch((e: unknown) => {
        if (live && !kept) setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      live = false;
    };
  }, [provider, attempt]);
  return { models, error, retry: () => setAttempt((a) => a + 1) };
}
