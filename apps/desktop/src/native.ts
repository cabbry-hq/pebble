import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import type { CaretRect } from "@/lib/field/caret";
import type { ChargeKey } from "@/lib/storage";

/**
 * The focused text box in another app, as the Rust side reads it through UI
 * Automation after each key: the text either side of the caret, and where the
 * word before the caret sits, in this overlay window's CSS pixels.
 */
export interface NativeField {
  /** The app's executable ("notepad.exe"), for per-app settings. */
  app: string;
  /** The app's name as people know it ("Notepad"). */
  appName: string;
  /** The window's title, which tells the model what's being written. */
  title: string;
  /** Up to 64 characters before the caret. */
  before: string;
  /** Up to 16 characters after it. */
  after: string;
  /** The word before the caret, for Candidates to point at. */
  anchor: CaretRect | null;
  /** The caret, or near it, for a Charge to point at. */
  caret: CaretRect | null;
  /** Where the caret is in the box and how long its text is, in UTF-16 units, where the app says. */
  offset: number | null;
  length: number | null;
}

/** A rectangle in the overlay window's CSS pixels. */
export interface NativeRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The focused box's text, for Marks: all of it, or around the caret when it's long. */
export interface BoxText {
  app: string;
  text: string;
  /** Where `text` starts in the box, in UTF-16 units. */
  offset: number;
}

/** A Mark's span in the box (UTF-16 units from its start), and the text it held. */
export interface MarkSpan {
  start: number;
  end: number;
  text: string;
}

/**
 * Where Marks sit: the part of the box on screen, per span a box per line
 * (null: not to draw), and the parts of the box other windows cover.
 */
export interface MarkBoxes {
  frame: NativeRect;
  boxes: (NativeRect[] | null)[];
  covers: NativeRect[];
  /** Time ran out with spans unmeasured: their `null` may be in sight. */
  more: boolean;
  /** Where the text sat: the same number while it hasn't moved. */
  view: number;
}

/** What a Rewrite would replace: the selection, or else the whole box. */
export interface NativeTarget {
  /** This capture's number, which `applyRewrite` quotes back. */
  id: number;
  /** Up to the limit asked for, and one character more. */
  text: string;
  /** No selection: the whole box. */
  whole: boolean;
  /** The character before the caret, so an inserted Rewrite can keep a gap from it. */
  beforeCaret: string;
}

/** A field (or none) and its number, which `setIsland` quotes back. */
export interface FieldEvent {
  seq: number;
  field: NativeField | null;
  /** Linux: the box while its text is out of date (as after Ctrl+A). No Candidates there, but a Charge can start. */
  stale?: NativeField | null;
}

/** A key the Rust hook kept from the app because the Island was offering something. */
export type IslandKey =
  | { key: "tab"; shift: boolean }
  | { key: "digit"; digit: number }
  | { key: "enter" }
  | { key: "space" }
  | { key: "esc" }
  | { key: "left" }
  | { key: "right" }
  | { key: "up" }
  | { key: "down" }
  /** A character typed over Rewrites. */
  | { key: "text"; text: string };

/**
 * Which keys the hook keeps from the app, as the extension's Island takes
 * them: none; Tab and Esc while Candidates show, with Enter too when the first
 * is selected ("Select the first suggestion"); in Pick Mode also the digits
 * up to the number of Candidates, Enter, Space and the arrows; over Rewrites,
 * Tab, the up and down arrows, Enter, Esc and the digits; while a Rewrite is
 * on its way, Esc alone.
 */
export type KeyLevel = "none" | "offering" | "selected" | "picking" | "rewrites" | "escape";

/** The Charge key went down alone, came up alone, or something else happened while it was down. */
export type ChargeEvent = "down" | "up" | "cancel";

export const onField = (cb: (event: FieldEvent) => void): Promise<UnlistenFn> =>
  listen<FieldEvent>("field", (e) => cb(e.payload));

export const onCharge = (cb: (event: ChargeEvent) => void): Promise<UnlistenFn> =>
  listen<ChargeEvent>("charge", (e) => cb(e.payload));

/** A scroll or a drag moved the text on screen; Rust sends this at most every 150 ms while it goes on. */
export const onMoving = (cb: () => void): Promise<UnlistenFn> => listen("moving", () => cb());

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
 * Replace the `deleteBefore` characters before the caret and the `deleteAfter`
 * after it, which together must read `expect`, with `text`, in field `seq`
 * (the one the Candidate was offered for). `paste` goes through the clipboard
 * (a Snippet, which may span lines); otherwise it's typed. Rejects with a
 * message when the text or the focus moved on.
 */
export const replaceBeforeCaret = (
  seq: number,
  deleteBefore: number,
  expect: string,
  text: string,
  paste = false,
  deleteAfter = 0,
): Promise<void> => invoke("replace_before_caret", { seq, deleteBefore, deleteAfter, expect, text, paste });

/** The focused box's text, up to `limit` UTF-16 units around the caret; null when there's no box. */
export const boxText = (limit: number): Promise<BoxText | null> => invoke("box_text", { limit });

/** Where `spans` sit in the focused box; null when there's no box. */
export const markBoxes = (spans: MarkSpan[]): Promise<MarkBoxes | null> => invoke("mark_boxes", { spans });

/**
 * Linux: how far each span moved since it was placed, `[dx, dy]`, while its text scrolls (null:
 * can't be told for that one); null when nothing placed was kept. Elsewhere always null.
 */
export const markMoved = (spans: MarkSpan[], view: number): Promise<([number, number] | null)[] | null> =>
  invoke("mark_moved", { spans, view });

/** What covers the box the Marks were last placed in; null when its window left the screen. */
export const markCovers = (): Promise<NativeRect[] | null> => invoke("mark_covers");

/** The Island has Marks on show, or no longer has: Linux looks often whether their text moved (`mark_watch`). */
export const markWatch = (on: boolean): Promise<void> => invoke("mark_watch", { on });

/** Open a web link in the writer's browser (on Linux, without an AppImage's libraries). */
export const openLink = (url: string): Promise<void> => invoke("open_link", { url });

/** Which key Charges, except in the `off` apps; null turns Charging off. */
export const setChargeKey = (key: ChargeKey | null, off: string[]): Promise<void> =>
  invoke("set_charge_key", { key, off });

/** Remember what a Rewrite would replace in the focused box. Rejects, saying why, when there's none. */
export const captureTarget = (limit: number): Promise<NativeTarget> => invoke("capture_target", { limit });

/**
 * Write a Rewrite over target `id`, if it's still the one captured last, or
 * (`insert`) at the caret. Rejects with "changed" when the text is no longer what was captured.
 */
export const applyRewrite = (id: number, text: string, insert: boolean): Promise<void> =>
  invoke("apply_rewrite", { id, text, insert });

/** Put `text` on the clipboard, kept out of its history. */
export const copyText = (text: string): Promise<void> => invoke("copy_text", { text });

/** Bring the Island forward to take typing (the Composer). */
export const focusIsland = (): Promise<void> => invoke("focus_island");

/** A Composer is opening (the Charge key's tap): Rust keeps every key for it until `composerReady`. */
export const composeStart = (): Promise<void> => invoke("compose_start");

/** The Composer has the keyboard: what was typed while it opened, for its Instruction. */
export const composerReady = (): Promise<string> => invoke("composer_ready");

/** The Composer isn't opening after all: what was typed meanwhile goes to the app. */
export const composeCancel = (): Promise<void> => invoke("compose_cancel");

/** A rectangle of the Island's window, in its CSS pixels. */
export interface Area {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Where the Island's window takes the pointer outside the Composer: the Island and its menus (Linux). */
export const islandRegion = (areas: Area[]): Promise<void> => invoke("island_region", { areas });

/** Give the keyboard back: to the app the Composer came from (`back`), or leave it where it is now. */
export const releaseIsland = (back: boolean): Promise<void> => invoke("release_island", { back });
