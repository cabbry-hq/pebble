// Types for the copied reference decoder (infer.mjs): the one entry point the adapter uses.

export interface GecEdit {
  /** UTF-16 offsets into the text given to `correct`. */
  start: number;
  end: number;
  replacement: string;
  family: string;
}

export interface GecLabels {
  labels: string[];
  /** Per family, and `default` for edits outside the families. */
  thresholds: Record<string, number>;
  passes?: number;
  [key: string]: unknown;
}

export function createCorrector(parts: {
  ort: unknown;
  modelBytes: Uint8Array;
  tokenizer: unknown;
  labels: GecLabels;
  infl: unknown;
  family: unknown;
}): Promise<{ correct: (text: string) => Promise<GecEdit[]> }>;
