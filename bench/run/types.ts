/** What the benchmark's runner passes between its parts. */

export type Lang = "en" | "es";

/** A checker as listed in bench/registry.ts. */
export interface SystemSpec {
  id: string;
  lang: Lang;
  /** harper: harper.js through grammar.ts; model: src/lib/marks/model with this folder's files; module: see registry.ts. */
  kind: "harper" | "model" | "module";
  folder?: string;
  module?: string;
  /** When the version was made, for the history chart; defaults to the model file's date. */
  date?: string;
  note?: string;
}

/** A system ready to run: resolved files, checksums and, for merged systems, its parts. */
export interface System {
  id: string;
  lang: Lang;
  kind: "harper" | "model" | "module" | "merged";
  /** Canonical checksum of what decides the system's output (model files, or harper.js's version). */
  checksum: string;
  date: string;
  /** Folder the run reads (a snapshot in the cache, so later runs see the same files). */
  folder?: string;
  module?: string;
  /** merged: the Harper system and the model system it combines. */
  parts?: [string, string];
  ships: boolean;
  note?: string;
}

/** One benchmark set as listed in bench/data/sets.json. */
export interface SetInfo {
  id: string;
  lang: Lang;
  domain: string;
  file: string;
  sha256: string;
  items: number;
}

/** One side of an item: the text a checker sees and the scored window in it. */
export interface Side {
  text: string;
  window: [number, number];
}

export interface Item {
  id: string;
  sides: { error: Side; clean?: Side };
}

/** A Mark as the runner stores it. */
export interface Flag {
  s: number;
  e: number;
  t: string;
  /** Candidate words, best first. */
  c: string[];
  l?: string;
  m?: string;
}

export interface Output {
  id: string;
  error: Flag[];
  clean?: Flag[];
}
