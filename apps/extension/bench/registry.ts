/**
 * Every checker the benchmark scores. Pebble's grammar is Harper alone (English); the
 * grammar models it once shipped were removed for v1, and their branches are kept as
 * `archive/*` tags (see docs/todo.md).
 *
 * A checker the extension doesn't run can be listed with `kind: "module"`: a file whose
 * default export takes `folder` and returns `(text) => Promise<Mark[]>`. Keep past
 * versions listed: when the benchmark changes, every listed version is scored again so
 * the history stays comparable.
 */
import type { SystemSpec } from "./run/types";

export const SYSTEMS: SystemSpec[] = [
  { id: "harper", lang: "en", kind: "harper", note: "harper.js as src/lib/marks/grammar.ts configures it (American)" },
];
