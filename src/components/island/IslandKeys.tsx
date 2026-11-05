import { HotkeysProvider, useAppHotkeys, useHotkey } from "@tanstack/react-hotkeys";
import type { IslandController } from "./use-island";

/**
 * The Island's keyboard. Rebindable commands live in the global scope and are
 * only enabled while they mean something, so Tab and Esc reach the page
 * untouched the rest of the time. Pick Mode, Learn and Rewrites each mount an
 * exclusive scope: while one is up, digits, Enter and arrows belong to the
 * Island; the moment it closes, they go back to the page.
 */
export function IslandKeys({ controller }: { controller: IslandController }) {
  const { state, enabled } = controller;
  const hotkeys = useAppHotkeys();
  // A site rule can leave Tab and Esc to the site's own fields (Sheets cells).
  const candidates = enabled && state.kind === "candidates" && !controller.noKeys;

  useHotkey(hotkeys["candidates.next"], () => controller.next(), { enabled: candidates });
  useHotkey(hotkeys["candidates.previous"], () => controller.previous(), { enabled: candidates });
  useHotkey(hotkeys["island.dismiss"], () => controller.dismiss(), {
    enabled:
      enabled &&
      !(controller.noKeys && (state.kind === "candidates" || state.kind === "hidden" || state.kind === "learn")) &&
      (state.kind !== "hidden" || controller.learnable),
  });
  useHotkey(hotkeys["site.toggle"], () => controller.toggleSite());

  if (state.kind === "candidates" && state.picking) {
    return (
      <HotkeysProvider scope="pick" exclusive={{ allow: ["global"] }}>
        <PickKeys controller={controller} count={state.candidates.length} />
      </HotkeysProvider>
    );
  }
  if (state.kind === "rewrites") {
    return (
      <HotkeysProvider scope="rewrites" exclusive={{ allow: ["global"] }}>
        <RewriteKeys controller={controller} count={state.rewrites.length} />
      </HotkeysProvider>
    );
  }
  if (state.kind === "learn") {
    return (
      <HotkeysProvider scope="learn" exclusive={{ allow: ["global"] }}>
        <LearnKeys controller={controller} />
      </HotkeysProvider>
    );
  }
  return null;
}

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
const fieldKeys = { ignoreInputs: false, capture: true } as const;

function PickKeys({ controller, count }: { controller: IslandController; count: number }) {
  for (const [i, digit] of DIGITS.entries()) {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- fixed-length list
    useHotkey(digit, () => controller.pick(i), { ...fieldKeys, enabled: i < count });
  }
  useHotkey("Enter", () => controller.acceptHighlighted(), fieldKeys);
  // Space accepts and types the space with the word, in one edit: an editor
  // that applies the word a moment later can't end up with the space first.
  useHotkey("Space", () => controller.acceptHighlighted(" "), fieldKeys);
  useHotkey("ArrowRight", () => controller.next(), fieldKeys);
  useHotkey("ArrowLeft", () => controller.previous(), fieldKeys);
  useHotkey("Escape", () => controller.leavePickMode(), fieldKeys);
  return null;
}

function RewriteKeys({ controller, count }: { controller: IslandController; count: number }) {
  for (const [i, digit] of DIGITS.entries()) {
    // eslint-disable-next-line react-hooks/rules-of-hooks -- fixed-length list
    useHotkey(digit, () => controller.applyRewrite(i), { ...fieldKeys, enabled: i < count });
  }
  useHotkey("ArrowDown", () => controller.moveRewrite(1), fieldKeys);
  useHotkey("ArrowUp", () => controller.moveRewrite(-1), fieldKeys);
  useHotkey("Enter", () => {
    const s = controller.state;
    if (s.kind === "rewrites") controller.applyRewrite(s.highlight);
  }, fieldKeys);
  useHotkey("Escape", () => controller.dismiss(), fieldKeys);
  return null;
}

function LearnKeys({ controller }: { controller: IslandController }) {
  useHotkey("Enter", () => controller.learn(), fieldKeys);
  useHotkey("Escape", () => controller.dismiss(), fieldKeys);
  return null;
}
