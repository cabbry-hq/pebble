import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useElectronApps } from "@/lib/electron-apps";
import { host } from "@/lib/host";
import { Group, Row } from "../layout";

const TITLE = "Apps made with Electron";
const WHY =
  "On Linux, apps like Slack, Discord and Obsidian keep their text from Pebble unless they start with an extra setting. Turn one on and Pebble adds it to the app's launcher. It works from the app's next start, once you've quit it from its tray icon too. Each app uses a little more memory, and screen readers and other accessibility tools can read its text, as they can in most apps. An AppImage shows here while it's open.";

/** Linux: the Electron apps installed, each one opened up to Pebble or not. */
export function ElectronAppsGroup() {
  const { apps, error, set, refresh } = useElectronApps();
  if (!host().electronApps || apps === null) return null;
  const on = apps.filter((a) => a.on);
  const action = (
    <div className="flex gap-1">
      {on.length > 1 && (
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            void set(
              on.map((a) => a.id),
              false,
            )
          }
        >
          Turn all off
        </Button>
      )}
      <Button variant="ghost" size="sm" onClick={refresh}>
        Look again
      </Button>
    </div>
  );
  return (
    <Group title={TITLE} description={WHY} action={action}>
      {apps.length === 0 && !error && (
        <p className="px-4 py-3 text-[13px] leading-5 text-muted-foreground">None found.</p>
      )}
      {apps.map((app) => (
        <Row
          key={app.id}
          label={app.name}
          hint={app.restart ? "Quit it and open it again for this to take effect." : undefined}
          htmlFor={`electron-${app.id}`}
        >
          <Switch id={`electron-${app.id}`} checked={app.on} onCheckedChange={(next) => void set([app.id], next)} />
        </Row>
      ))}
      {error && (
        <p className="px-4 py-3 text-[13px] leading-5 text-destructive" aria-live="polite">
          {error}
        </p>
      )}
    </Group>
  );
}
