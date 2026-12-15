import {
  IconArrowBarToRight,
  IconArrowDown,
  IconArrowLeft,
  IconArrowRight,
  IconArrowUp,
  IconBackspace,
  IconCornerDownLeft,
  IconSpace,
  type Icon,
} from "@tabler/icons-react";
import { formatForDisplay, type Hotkey } from "@tanstack/react-hotkeys";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";

export const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
/** The desktop app on Linux (GNOME or KDE Plasma); elsewhere off a Mac is Windows. */
export const isLinux = !isMac && /Linux/.test(navigator.platform);
/** The desktop app on KDE Plasma, as the app tells each page (`browser_args` in `pages.rs`). */
export const isKde = isLinux && (globalThis as { __PEBBLE_DESKTOP__?: string }).__PEBBLE_DESKTOP__ === "kde";

/**
 * Keys whose display is a glyph (⇥ ↵ ␣ ⌫ and arrows) are drawn as icons that
 * nearly fill their keycap; the text glyphs render far too small to read.
 */
const ICONS: Record<string, { icon: Icon; name: string }> = {
  "⇥": { icon: IconArrowBarToRight, name: "Tab" },
  "↵": { icon: IconCornerDownLeft, name: isMac ? "Return" : "Enter" },
  "␣": { icon: IconSpace, name: "Space" },
  "⌫": { icon: IconBackspace, name: isMac ? "Delete" : "Backspace" },
  "⌦": { icon: IconBackspace, name: "Delete" },
  "↑": { icon: IconArrowUp, name: "Up" },
  "↓": { icon: IconArrowDown, name: "Down" },
  "←": { icon: IconArrowLeft, name: "Left" },
  "→": { icon: IconArrowRight, name: "Right" },
};

function parts(hotkey: Hotkey): string[] {
  const p = formatForDisplay(hotkey as never, { parts: true }) as unknown as (string | string[])[];
  return p.flat();
}

/** Words for screen readers and aria-labels: "Ctrl Shift .", "Tab", "Enter". */
export function keyLabel(hotkey: Hotkey): string {
  return parts(hotkey)
    .map((k) => ICONS[k]?.name ?? k)
    .join(" ");
}

/** One keycap per key of a hotkey: icons for glyph keys, text for the rest. */
export function KeyCaps({
  hotkey,
  className,
  capClassName,
}: {
  hotkey: Hotkey;
  className?: string;
  capClassName?: string;
}) {
  return (
    <KbdGroup className={className} aria-label={keyLabel(hotkey)}>
      {parts(hotkey).map((k, i) => {
        const glyph = ICONS[k];
        return glyph ? (
          // ~3px between the icon and the cap's edge: the icon is the key.
          <Kbd key={i} className={cn("px-[3px]", capClassName)} aria-hidden>
            <glyph.icon className="size-4" stroke={2} />
          </Kbd>
        ) : (
          <Kbd key={i} className={capClassName} aria-hidden>
            {k}
          </Kbd>
        );
      })}
    </KbdGroup>
  );
}

/** The Charge key's full name, for settings. */
export const CHARGE_KEY_LABELS: Record<"Alt" | "AltRight" | "Control", string> = {
  Alt: isMac ? "⌥ Option" : "Alt",
  AltRight: isMac ? "Right ⌥ Option" : "Right Alt",
  Control: isMac ? "⌃ Control" : "Ctrl",
};

/** The Charge key's cap label: a held modifier, not a hotkey chord. */
export function chargeKeyLabel(key: "Alt" | "AltRight" | "Control"): string {
  if (key === "Control") return isMac ? "⌃" : "Ctrl";
  if (key === "AltRight") return isMac ? "Right ⌥" : "Right Alt";
  return isMac ? "⌥" : "Alt";
}
