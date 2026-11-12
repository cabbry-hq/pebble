import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { CaretRect } from "@/lib/field/caret";

/**
 * The focused text box in another app, as the Rust side reads it through UI
 * Automation after each key: the text either side of the caret, and where the
 * word before the caret sits, in this overlay window's CSS pixels.
 */
export interface NativeField {
  /** The app's executable ("notepad.exe"), for per-app settings. */
  app: string;
  /** Up to 64 characters before the caret. */
  before: string;
  /** Up to 16 characters after it. */
  after: string;
  /** The word before the caret (or the caret itself), for the Island to point at. */
  anchor: CaretRect | null;
}

/** A field (or none) and its number, which `setIsland` quotes back. */
export interface FieldEvent {
  seq: number;
  field: NativeField | null;
}

/** A key the Rust hook kept from the app because the Island was offering something. */
export type IslandKey =
  | { key: "tab"; shift: boolean }
  | { key: "digit"; digit: number }
  | { key: "enter" }
  | { key: "space" }
  | { key: "esc" }
  | { key: "left" }
  | { key: "right" };

/**
 * Which keys the hook keeps from the app, as the extension's Island takes
 * them: none; Tab and Esc while Candidates show; in Pick Mode also the digits
 * up to the number of Candidates, Enter, Space and the arrows.
 */
export type KeyLevel = "none" | "offering" | "picking";

export const onField = (cb: (event: FieldEvent) => void): Promise<UnlistenFn> =>
  listen<FieldEvent>("field", (e) => cb(e.payload));

export const onIslandKey = (cb: (key: IslandKey) => void): Promise<UnlistenFn> =>
  listen<IslandKey>("island-key", (e) => cb(e.payload));

/**
 * What the Island shows for field `seq`. Rust keeps keys only for the field it
 * last reported, so a level meant for an older one is ignored; `visible`
 * shows or hides the overlay window.
 */
export const setIsland = (island: { level: KeyLevel; count: number; seq: number; visible: boolean }): Promise<void> =>
  invoke("set_island", island);

/** Give the app back a key the hook kept but the Island had no use for. */
export const passKey = (key: IslandKey): Promise<void> => invoke("pass_key", { key });

/**
 * Replace the `deleteBefore` characters before the caret, which must read
 * `expect`, with `text`, in field `seq` (the one the Candidate was offered
 * for). Rejects with a message when the text or the focus moved on.
 */
export const replaceBeforeCaret = (seq: number, deleteBefore: number, expect: string, text: string): Promise<void> =>
  invoke("replace_before_caret", { seq, deleteBefore, expect, text });
