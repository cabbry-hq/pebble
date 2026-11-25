import type { ModelOption } from "@/lib/messages";

/** Every reasoning effort OpenRouter names, least first. */
const ORDER = ["none", "minimal", "low", "medium", "high", "xhigh", "max"];

export const EFFORT_LABELS: Record<string, string> = {
  none: "Off",
  minimal: "Minimal",
  low: "Low",
  medium: "Medium",
  high: "High",
  xhigh: "Extra high",
  max: "Max",
};

/** The efforts a model lists, known ones only, least first. */
export const sortEfforts = (efforts: string[]): string[] => ORDER.filter((e) => efforts.includes(e));

/**
 * The effort to keep after picking `model`: the current one when the model
 * takes it (or lists none, so there is nothing to match), else the model's
 * own default.
 */
export function effortFor(model: ModelOption, current: string): string {
  const efforts = model.efforts ?? [];
  if (!efforts.length || efforts.includes(current)) return current;
  return model.defaultEffort && efforts.includes(model.defaultEffort) ? model.defaultEffort : efforts[0];
}
