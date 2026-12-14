import { IconAccessible } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { host } from "@/lib/host";

/** How often the note asks again while it waits for the writer in System Settings. */
const POLL_MS = 1500;

/**
 * The Mac: until the writer allows Pebble under Privacy & Security ▸
 * Accessibility, macOS shows it nothing of what they type, and Pebble does
 * nothing at all. This says so, with the way there, and goes once allowed.
 * Nothing elsewhere (the host has no `accessibility`).
 */
export function AccessibilityNote({ className }: { className?: string }) {
  const access = host().accessibility;
  const [allowed, setAllowed] = useState<boolean | null>(null);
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
  return (
    <div role="alert" className={className}>
      <div className="flex items-start gap-3">
        <IconAccessible aria-hidden className="mt-0.5 size-5 shrink-0 text-destructive" stroke={1.75} />
        <div className="flex min-w-0 flex-col gap-2">
          <p className="text-[13.5px] leading-5">
            <span className="font-medium">Pebble needs Accessibility to work.</span> macOS shows it what you type only
            once you turn Pebble on in System Settings, under Privacy & Security ▸ Accessibility.
          </p>
          <div>
            <Button size="sm" variant="outline" onClick={() => void access.openSettings()}>
              Open System Settings
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
