import { Button } from "@/components/ui/button";
import { host } from "@/lib/host";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { trayPlace } from "@/lib/wording";
import { Group, PageHeader, Row } from "../layout";
import { ElectronAppsGroup } from "./electron-apps";

const desktop = () => host().kind === "desktop";

/** Desktop: the apps Pebble is off in, and (Linux) the Electron apps it can open up. */
export function AppsPage() {
  return (
    <>
      <PageHeader title="Apps">The apps Pebble works in.</PageHeader>
      <OffGroup />
      {host().electronApps && <ElectronAppsGroup />}
    </>
  );
}

/** Extension: the sites Pebble is off on. */
export function WebsitesPage() {
  return (
    <>
      <PageHeader title="Websites">The sites Pebble works on.</PageHeader>
      <OffGroup />
    </>
  );
}

function OffGroup() {
  const [sites, setSites] = useStored(settings.disabledSites);
  const [names] = useStored(settings.appNames);
  const title = desktop() ? "Apps where Pebble is off" : "Sites where Pebble is off";
  const description = desktop()
    ? `Turn Pebble off for an app from its icon ${trayPlace()}, while you're in that app.`
    : "Turn Pebble off for a site from the toolbar popup.";
  // Nothing turned off: one quiet line, not an empty card.
  if (sites && sites.length === 0)
    return (
      <section className="flex flex-col gap-0.5">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">{title}</h2>
        <p className="text-[13px] leading-5 text-pretty text-muted-foreground">None. {description}</p>
      </section>
    );
  return (
    <Group title={title} description={description}>
      {(sites ?? []).map((site) => (
        <Row key={site} label={<span className="font-normal tabular-nums">{names?.[site] ?? site}</span>}>
          <Button variant="ghost" size="sm" onClick={() => setSites((sites ?? []).filter((s) => s !== site))}>
            Turn back on
          </Button>
        </Row>
      ))}
    </Group>
  );
}
