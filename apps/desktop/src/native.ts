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

/** A key the Rust hook kept from the app because the Island was offering something. */
export type IslandKey =
  | { key: "tab"; shift: boolean }
  | { key: "digit"; digit: number }
  | { key: "enter" }
  | { key: "space" }
  | { key: "esc" };

/**
 * Which keys the hook keeps from the app: none; Tab, the digits and Esc while
 * Candidates show; also Enter and Space while picking one with Tab.
 */
export type KeyLevel = "none" | "offering" | "picking";

export const onField = (cb: (field: NativeField | null) => void): Promise<UnlistenFn> =>
  listen<NativeField | null>("field", (e) => cb(e.payload));

export const onIslandKey = (cb: (key: IslandKey) => void): Promise<UnlistenFn> =>
  listen<IslandKey>("island-key", (e) => cb(e.payload));

export const setKeyLevel = (level: KeyLevel): Promise<void> => invoke("set_key_level", { level });

/**
 * Replace the `deleteBefore` characters before the caret, which must read
 * `expect`, with `text`. Rejects with a message when the text changed.
 */
export const replaceBeforeCaret = (deleteBefore: number, expect: string, text: string): Promise<void> =>
  invoke("replace_before_caret", { deleteBefore, expect, text });
