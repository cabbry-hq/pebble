import { IconBrandChrome } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { AccessibilityNote } from "@/components/accessibility-note";
import { host } from "@/lib/host";
import { isLinux, isMac } from "@/lib/keys";
import { startAtLoginLabel } from "@/lib/wording";
import { Choices, Heading } from "./choices";

/**
 * Where the browser extension is listed. Pebble for Windows stays out of
 * browsers, where the extension does the job, so setup points there.
 * Still a search: the listing's own address isn't known yet.
 */
export const CHROME_EXTENSION_URL = "https://chromewebstore.google.com/search/Pebble";

type Start = "login" | "manual";

/** Desktop only: start at login, the Mac's Accessibility permission, and the extension for the browser. */
export function DesktopStep({ onCommit }: { onCommit: () => void }) {
  const startAtLogin = host().startAtLogin;
  const [start, setStart] = useState<Start | null>(null);
  useEffect(() => {
    void startAtLogin?.get().then(
      (on) => setStart(on ? "login" : "manual"),
      () => setStart("manual"),
    );
  }, [startAtLogin]);
  const [refused, setRefused] = useState<string | null>(null);
  const change = (next: Start) => {
    setStart(next);
    setRefused(null);
    // On a Mac run from its disk image, Pebble won't be there at the next login: say so, and keep what's there.
    void startAtLogin?.set(next === "login").catch((error: unknown) => {
      setRefused(error instanceof Error ? error.message : String(error));
      setStart("manual");
    });
  };
  return (
    <>
      <Heading
        id="desktop-title"
        title={
          isMac
            ? "Open Pebble when you log in?"
            : isLinux
              ? "Start Pebble when you log in?"
              : "Start Pebble with Windows?"
        }
      >
        Pebble waits {isMac ? "in the menu bar" : isLinux ? "in the top bar" : "by the clock"} and helps in every app.
        If it starts on its own, it's there whenever you write.
      </Heading>
      {start && (
        <Choices<Start>
          labelledBy="desktop-title"
          value={start}
          onChange={change}
          onCommit={onCommit}
          options={[
            { value: "login", label: startAtLoginLabel(), hint: "Most people pick this" },
            { value: "manual", label: "Only when I open it" },
          ]}
        />
      )}
      <AccessibilityNote className="mt-5" />
      {refused && (
        <p className="mt-3 text-[13px] leading-5 text-destructive" aria-live="polite">
          {refused}
        </p>
      )}
      <p className="mt-5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] leading-5 text-muted-foreground">
        <IconBrandChrome aria-hidden className="size-4 text-foreground" stroke={1.75} />
        In Chrome, Pebble works as an extension.
        <button
          type="button"
          className="font-medium text-foreground underline decoration-foreground/30 underline-offset-2 hover:decoration-foreground"
          onClick={() => void host().openUrl(CHROME_EXTENSION_URL)}
        >
          Get it for Chrome
        </button>
      </p>
    </>
  );
}
