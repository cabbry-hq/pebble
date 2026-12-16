import { useState } from "react";
import { namesOf } from "@/lib/electron-apps";
import type { ElectronApp } from "@/lib/host";
import { Choices, Heading } from "./choices";

type Answer = "all" | "later";

/**
 * Linux, when Electron apps are installed: open them up to Pebble, from each
 * app's next start. Saved as it's picked, like every step; "Not now" takes
 * back only what this step turned on (`turnedOn`, kept by the card so going
 * back and forth remembers it), never an app the writer had on already.
 */
export function ElectronStep({
  apps,
  set,
  error,
  turnedOn,
  setTurnedOn,
  onCommit,
}: {
  apps: ElectronApp[];
  set: (ids: string[], on: boolean) => Promise<void>;
  error: string | null;
  turnedOn: string[];
  setTurnedOn: (ids: string[]) => void;
  onCommit: () => void;
}) {
  const [answer, setAnswer] = useState<Answer>(turnedOn.length > 0 || apps.every((a) => a.on) ? "all" : "later");
  const change = (next: Answer) => {
    setAnswer(next);
    if (next === "all") {
      const fresh = apps.filter((a) => !a.on).map((a) => a.id);
      setTurnedOn([...new Set([...turnedOn, ...fresh])]);
      void set(fresh, true);
    } else {
      void set(turnedOn, false);
      setTurnedOn([]);
    }
  };
  const one = apps.length === 1;
  return (
    <>
      <Heading id="electron-title" title={one ? `Help in ${apps[0].name} too?` : "Help in these apps too?"}>
        {namesOf(apps)} {one ? "is" : "are"} made with Electron, which keeps its text from Pebble on Linux unless it
        starts with an extra setting. Pebble adds it to {one ? "the app's launcher" : "their launchers"}. It works from{" "}
        {one ? "its" : "each one's"} next start, once you've quit {one ? "it" : "each"} from its tray icon too, and uses
        a little more memory.
      </Heading>
      <Choices<Answer>
        labelledBy="electron-title"
        value={answer}
        onChange={change}
        onCommit={onCommit}
        options={[
          { value: "all", label: one ? "Yes" : "Yes, all of them", hint: "From the next start" },
          { value: "later", label: "Not now", hint: "Settings has them one by one" },
        ]}
      />
      {error && (
        <p className="mt-3 text-[13px] leading-5 text-destructive" aria-live="polite">
          {error}
        </p>
      )}
    </>
  );
}
