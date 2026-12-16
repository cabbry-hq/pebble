import { IconAppWindow } from "@tabler/icons-react";
import { useEffect, useId, useRef, useState } from "react";
import { LockedNote } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePro } from "@/lib/pro";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { Group } from "../layout";
import { StyleRow } from "./site-styles";

/**
 * Pro, on desktop: an app's own Style, used in place of the default there.
 * Apps are known by their program file ("slack.exe") or bundle id
 * ("com.tinyspeck.slackmacgap"), which the desktop app records with the name
 * people know each one by as the writer types in it; this lists them by name.
 */
export function AppStyles({ styles, focusApp }: { styles: settings.Style[]; focusApp?: string }) {
  const [map, setMap] = useStored(settings.siteStyles);
  const [names] = useStored(settings.appNames);
  const [fallbackId] = useStored(settings.defaultStyleId);
  const pro = usePro();
  const pickerId = useId();
  const nameOf = (app: string) => names?.[app] ?? app;
  const entries = Object.entries(map ?? {}).sort(([a], [b]) => nameOf(a).localeCompare(nameOf(b)));
  // Apps written in that have no Style of their own yet.
  const choices = Object.keys(names ?? {})
    .filter((app) => !(app in (map ?? {})))
    .sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  const [chosen, setChosen] = useState("");
  // Opened from the Composer in an app: that app starts chosen, unless it has its row.
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !map || !names || !focusApp) return;
    seeded.current = true;
    if (!(focusApp in map) && focusApp in names) setChosen(focusApp);
  }, [map, names, focusApp]);
  const add = () => {
    if (!chosen) return;
    const pick = styles.find((s) => s.id !== fallbackId) ?? styles[0];
    if (pick) setMap({ ...map, [chosen]: pick.id });
    setChosen("");
  };

  return (
    <Group title="Styles per app" description="In these apps, rewrites follow their own Style instead of your default.">
      {pro === false ? (
        <LockedNote feature="site-styles">
          Pick a Style for any app you write in, and rewrites there use it without switching.
        </LockedNote>
      ) : (
        <>
          {entries.map(([app, id]) => (
            <StyleRow
              key={app}
              name={nameOf(app)}
              icon={IconAppWindow}
              styleId={id}
              styles={styles}
              highlighted={app === focusApp}
              onChange={(v) => setMap({ ...map, [app]: v })}
              onRemove={() => {
                const next = { ...map };
                delete next[app];
                setMap(next);
              }}
            />
          ))}
          {choices.length ? (
            <form
              className="flex items-center gap-2 px-4 py-2.5"
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
            >
              <label htmlFor={pickerId} className="sr-only">
                App
              </label>
              <Select
                value={chosen || null}
                onValueChange={(v) => setChosen(v ?? "")}
                items={Object.fromEntries(choices.map((app) => [app, nameOf(app)]))}
              >
                <SelectTrigger id={pickerId} className="flex-1">
                  <SelectValue placeholder="Choose an app you've written in" />
                </SelectTrigger>
                <SelectContent>
                  {choices.map((app) => (
                    <SelectItem key={app} value={app} title={nameOf(app)}>
                      <span className="truncate">{nameOf(app)}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button type="submit" variant="outline" disabled={!chosen}>
                Add app
              </Button>
            </form>
          ) : (
            <p className="px-4 py-3 text-[12.5px] text-muted-foreground">
              Apps show here to choose from once you've written in them with Pebble on.
            </p>
          )}
        </>
      )}
    </Group>
  );
}
