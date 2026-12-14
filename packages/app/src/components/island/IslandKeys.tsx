import { HotkeysProvider, useAppHotkeys, useHotkey, useHotkeys } from "@tanstack/react-hotkeys";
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
  // Help opened by the pointer resting on a Mark leaves Tab and Enter to the page: the writer's hands are elsewhere.
  const candidates = enabled && state.kind === "candidates" && !controller.noKeys && state.via !== "hover";
  // A Field that types through a frame of its own (Google Docs) has its keys there, not in this page.
  const target = controller.keys;

  useHotkey(
    hotkeys["candidates.next"],
    real(() => controller.next()),
    { enabled: candidates, target },
  );
  useHotkey(
    hotkeys["candidates.previous"],
    real(() => controller.previous()),
    { enabled: candidates, target },
  );
  // After an Esc closed the Candidates, a second one may offer to learn the
  // word; one that doesn't (the caret is elsewhere now) leaves the key to the page.
  useHotkey(
    hotkeys["island.dismiss"],
    real(() => controller.dismiss()),
    {
      target,
      enabled:
        enabled &&
        !(controller.noKeys && (state.kind === "candidates" || state.kind === "hidden" || state.kind === "learn")) &&
        (state.kind !== "hidden" || controller.learnable),
    },
  );
  // "Select the first suggestion": a Candidate is picked before Pick Mode, and
  // Enter takes it. Digits and Space still type, since Pick Mode hasn't started.
  useHotkey(
    "Enter",
    real(() => controller.acceptHighlighted()),
    {
      ...fieldKeys,
      target,
      enabled: candidates && !state.picking && state.highlight >= 0,
    },
  );

  // Off on this site: no scope may keep digits, Enter or arrows from the page.
  if (!enabled) return null;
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

/**
 * Run only for real key presses, and only then take the key from the page
 * (and its default from the browser), unless `fn` returns false for a key that
 * did nothing the writer can see. A page can dispatch fake keydowns: they
 * must not pick, apply a Rewrite or toggle the site, and they reach the
 * page's own listeners as the page sent them.
 */
const real = (fn: () => boolean | void) => (e: KeyboardEvent) => {
  if (!e.isTrusted || fn() === false) return;
  e.preventDefault();
  e.stopPropagation();
};

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
/** In the writer's Field, before the page's own handlers. `real` decides whether a key is taken. */
const fieldKeys = { ignoreInputs: false, capture: true, preventDefault: false, stopPropagation: false } as const;

function PickKeys({ controller, count }: { controller: IslandController; count: number }) {
  const keys = { ...fieldKeys, target: controller.keys };
  useHotkeys(
    DIGITS.map((digit, i) => ({
      hotkey: digit,
      callback: real(() => controller.pick(i)),
      options: { enabled: i < count },
    })),
    keys,
  );
  useHotkey(
    "Enter",
    real(() => controller.acceptHighlighted()),
    keys,
  );
  // Space accepts and types the space with the word, in one edit: an editor
  // that applies the word a moment later can't end up with the space first.
  useHotkey(
    "Space",
    real(() => controller.acceptHighlighted(" ")),
    keys,
  );
  useHotkey(
    "ArrowRight",
    real(() => controller.next()),
    keys,
  );
  useHotkey(
    "ArrowLeft",
    real(() => controller.previous()),
    keys,
  );
  useHotkey(
    "Escape",
    real(() => controller.leavePickMode()),
    keys,
  );
  return null;
}

function RewriteKeys({ controller, count }: { controller: IslandController; count: number }) {
  const keys = { ...fieldKeys, target: controller.keys };
  useHotkeys(
    DIGITS.map((digit, i) => ({
      hotkey: digit,
      callback: real(() => void controller.applyRewrite(i)),
      options: { enabled: i < count },
    })),
    keys,
  );
  useHotkey(
    "ArrowDown",
    real(() => controller.moveRewrite(1)),
    keys,
  );
  useHotkey(
    "ArrowUp",
    real(() => controller.moveRewrite(-1)),
    keys,
  );
  // Tab cycles too, round from the last back to the first, as in the Candidates.
  useHotkey(
    "Tab",
    real(() => controller.moveRewrite(1)),
    keys,
  );
  useHotkey(
    "Shift+Tab",
    real(() => controller.moveRewrite(-1)),
    keys,
  );
  useHotkey(
    "Enter",
    real(() => {
      const s = controller.state;
      if (s.kind === "rewrites") void controller.applyRewrite(s.highlight);
    }),
    keys,
  );
  useHotkey(
    "Escape",
    real(() => controller.dismiss()),
    keys,
  );
  return null;
}

function LearnKeys({ controller }: { controller: IslandController }) {
  const keys = { ...fieldKeys, target: controller.keys };
  useHotkey(
    "Enter",
    real(() => controller.learn()),
    keys,
  );
  useHotkey(
    "Escape",
    real(() => controller.dismiss()),
    keys,
  );
  return null;
}
