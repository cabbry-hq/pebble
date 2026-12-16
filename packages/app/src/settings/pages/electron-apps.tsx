import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useElectronApps } from "@/lib/electron-apps";
import { host } from "@/lib/host";
import { Group, PageHeader, Row } from "../layout";

/** Linux: the Electron apps installed, each one opened up to Pebble or not. */
export function ElectronAppsPage() {
  return (
    <>
      <PageHeader title="Electron apps">
        On Linux, apps made with Electron, like Slack, Discord and Obsidian, keep their text from Pebble unless they
        start with an extra setting. Turn one on and Pebble adds it to the app's launcher.
      </PageHeader>
      {host().electronApps ? <AppsGroup /> : <p className="text-[13px] text-muted-foreground">Only on Linux.</p>}
    </>
  );
}

function AppsGroup() {
  const { apps, error, set, refresh } = useElectronApps();
  const on = apps?.filter((a) => a.on) ?? [];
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
    <Group
      title="Apps"
      description="It works from the app's next start, once you've quit it from its tray icon too. Each app uses a little more memory, and screen readers and other accessibility tools can read its text, as they can in most apps. An AppImage shows here while it's open."
      action={action}
    >
      {apps?.length === 0 && !error && (
        <p className="px-4 py-3 text-[13px] leading-5 text-muted-foreground">None found.</p>
      )}
      {apps?.map((app) => (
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
