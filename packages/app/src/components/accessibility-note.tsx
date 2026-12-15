import { IconAccessible, IconPuzzle } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { host } from "@/lib/host";

/** How often the note asks again while it waits for the writer in System Settings. */
const POLL_MS = 1500;

/**
 * The Mac: until the writer allows Pebble under Privacy & Security ▸
 * Accessibility, macOS shows it nothing of what they type, and Pebble does
 * nothing at all. Linux: the same until Pebble's GNOME extension is on, which
 * GNOME starts only at login. This says so, with the way there, and goes once
 * allowed. Nothing elsewhere (the host has no `accessibility`).
 */
export function AccessibilityNote({ className }: { className?: string }) {
  const access = host().accessibility;
  const [allowed, setAllowed] = useState<boolean | null>(null);
  /** The GNOME extension is installed and on, waiting for the next login. */
  const [turnedOn, setTurnedOn] = useState(false);
  useEffect(() => {
    if (!access) return;
    let stopped = false;
    const ask = () =>
      void access.allowed().then(
        (yes) => stopped || setAllowed(yes),
        () => {},
      );
    ask();
    const timer = setInterval(ask, POLL_MS);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [access]);
  if (!access || allowed !== false) return null;
  const gnome = access.kind === "gnome";
  const Icon = gnome ? IconPuzzle : IconAccessible;
  const turnOn = () => void access.openSettings().then(() => setTurnedOn(gnome));
  return (
    <div role="alert" className={className}>
      <div className="flex items-start gap-3">
        <Icon aria-hidden className="mt-0.5 size-5 shrink-0 text-destructive" stroke={1.75} />
        <div className="flex min-w-0 flex-col gap-2">
          {gnome ? (
            <p className="text-[13.5px] leading-5">
              {turnedOn ? (
                <>
                  <span className="font-medium">Log out and back in to finish.</span> GNOME starts Pebble's extension
                  when you log in, and Pebble works from then on.
                </>
              ) : (
                <>
                  <span className="font-medium">Pebble needs its GNOME extension to work.</span> The extension shows
                  Pebble the text box you're typing in and puts Pebble at your cursor. Turn it on, then log out and back
                  in once.
                </>
              )}
            </p>
          ) : (
            <p className="text-[13.5px] leading-5">
              <span className="font-medium">Pebble needs Accessibility to work.</span> macOS shows it what you type only
              once you turn Pebble on in System Settings, under Privacy & Security ▸ Accessibility.
            </p>
          )}
          {!turnedOn && (
            <div>
              <Button size="sm" variant="outline" onClick={turnOn}>
                {gnome ? "Turn it on" : "Open System Settings"}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
