import type { ModelOption } from "@/lib/messages";
import type { Provider } from "@/lib/storage";
import { chatgptTransport } from "./chatgpt";
import { sortEfforts } from "./effort";

const CODEX_FALLBACK_VERSION = "0.144.1";
/** Model lists change rarely; Settings keeps its own copy too (`use-models.ts`). */
const CACHE_MS = 24 * 60 * 60_000;
/** In flight or settled; Settings asks twice at once (the model and its efforts). */
const cache = new Map<Provider, { at: number; models: Promise<ModelOption[]> }>();

/** The Codex model catalog only lists models a client this new may use. */
async function codexClientVersion(): Promise<string> {
  try {
    const res = await fetch("https://registry.npmjs.org/@openai/codex/latest");
    const version = ((await res.json()) as { version?: string }).version;
    return version?.match(/^\d+\.\d+\.\d+/)?.[0] ?? CODEX_FALLBACK_VERSION;
  } catch {
    return CODEX_FALLBACK_VERSION;
  }
}

interface CodexModel {
  slug?: string;
  display_name?: string;
  description?: string;
  visibility?: string;
  supported_in_api?: boolean;
  supported_reasoning_levels?: ({ effort?: string } | string)[];
}

async function chatgptModels(): Promise<ModelOption[]> {
  const version = await codexClientVersion();
  const res = await chatgptTransport().request(`/models?client_version=${version}`);
  if (!res.ok) throw new Error(`ChatGPT would not list models (HTTP ${res.status}).`);
  const body = (await res.json()) as { models?: CodexModel[] };
  return (body.models ?? [])
    .filter((m) => m.slug && m.supported_in_api !== false && (m.visibility ?? "list") === "list")
    .map((m) => ({
      id: m.slug!,
      name: m.display_name ?? m.slug!,
      detail: m.description,
      efforts: (m.supported_reasoning_levels ?? [])
        .map((l) => (typeof l === "string" ? l : l.effort))
        .filter((e): e is string => e === "low" || e === "medium" || e === "high"),
    }));
}

interface OpenRouterModel {
  id: string;
  name?: string;
  supported_parameters?: string[];
  architecture?: { output_modalities?: string[] };
  pricing?: { prompt?: string; completion?: string };
  context_length?: number;
  reasoning?: { supported_efforts?: string[]; default_effort?: string } | null;
}

const perMillion = (perToken?: string) =>
  perToken === undefined ? "?" : `$${(Number(perToken) * 1e6).toFixed(2).replace(/\.00$/, "")}`;

/**
 * Public list; only models that can return structured output (Rewrites are a
 * JSON list). Each model's `reasoning` says which efforts it takes.
 */
async function openrouterModels(): Promise<ModelOption[]> {
  const res = await fetch("https://openrouter.ai/api/v1/models");
  if (!res.ok) throw new Error(`OpenRouter would not list models (HTTP ${res.status}).`);
  const body = (await res.json()) as { data?: OpenRouterModel[] };
  return (body.data ?? [])
    .filter(
      (m) =>
        (m.supported_parameters ?? []).some((p) => p === "structured_outputs" || p === "response_format") &&
        (m.architecture?.output_modalities ?? ["text"]).includes("text"),
    )
    .map((m) => ({
      id: m.id,
      name: m.name ?? m.id,
      detail: `${perMillion(m.pricing?.prompt)} in · ${perMillion(m.pricing?.completion)} out per 1M tokens`,
      efforts: sortEfforts(m.reasoning?.supported_efforts ?? []),
      defaultEffort: m.reasoning?.default_effort,
    }));
}

export async function listModels(provider: Provider): Promise<ModelOption[]> {
  const hit = cache.get(provider);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.models;
  const models = provider === "chatgpt" ? chatgptModels() : openrouterModels();
  cache.set(provider, { at: Date.now(), models });
  // A failed list is asked again next time, not kept for a day.
  void models.catch(() => {
    if (cache.get(provider)?.models === models) cache.delete(provider);
  });
  return models;
}
