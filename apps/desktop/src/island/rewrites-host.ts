import type { IslandState } from "@/components/island/state";
import type { NativeField, NativeTarget } from "~/native";
import type { IslandStore } from "./store";

/** What the Rewrites part needs from the session around it. */
export interface RewritesHost {
  store: IslandStore;
  /** The newest field Rust reported. */
  field(): NativeField | null;
  /** Point the Island at the caret, if it's opening now. */
  anchorAtCaret(): void;
  hide(): void;
  message(text: string, tone: "error" | "info"): void;
}

export interface Charge {
  before: IslandState;
  /** The box the key went down in. */
  field: NativeField;
  target: Promise<NativeTarget | null>;
  show: ReturnType<typeof setTimeout>;
  timer: ReturnType<typeof setTimeout>;
  fired: boolean;
  /** The key came up first: a Composer is opening, and Rust keeps the keys typed meanwhile for it. */
  tapped: boolean;
  /** The pill is up, so a cancel has something to take down. */
  shown: boolean;
}
