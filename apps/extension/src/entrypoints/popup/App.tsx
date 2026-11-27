import { IconArrowRight, IconArrowUpRight, IconWorld } from "@tabler/icons-react";
import { useEffect, useId, useState, type ReactNode } from "react";
import { browser } from "#imports";
import { DevProSwitch } from "@/components/dev-pro";
import { DiscordLink, DiscordMark } from "@/components/discord-link";
import { Tabs, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { ProBadge, UpgradeSheet } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useAiStatus } from "@/lib/ai/use-ai-status";
import { chargeKeyLabel } from "@/lib/keys";
import { request } from "@/lib/messages";
import { PRICE, PRO_PITCH, usePro } from "@/lib/pro";
import { sitePitch, siteOf } from "@/lib/site-kinds";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { type Place, placeOf } from "~/lib/here";
import { Elsewhere } from "./Elsewhere";
import { Scene } from "./Scene";

/** Opens a settings page in a tab, or the settings home without a path. */
const openSettings = (path?: string) => {
  void request("options:open", path ? { path } : null);
  window.close();
};

export default function App() {
  const [place, setPlace] = useState<Place | undefined>(undefined);
  const [icon, setIcon] = useState<string | undefined>(undefined);
  const [sites, setSites] = useStored(settings.disabledSites);
  const [candidates, setCandidates] = useStored(settings.candidatesEnabled);
  const [rewrites, setRewrites] = useStored(settings.rewritesEnabled);
  const pro = usePro();
  /** The Pro row opens the upgrade sheet in the popup itself. */
  const [upgrading, setUpgrading] = useState(false);

  useEffect(() => {
    void browser.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
      setIcon(tab?.favIconUrl);
      setPlace(await placeOf(tab ?? {}));
    });
  }, []);

  const host = place?.kind === "site" ? place.host : null;
  const works = place?.kind === "site" || place?.kind === "file";
  const on = !host || !(sites ?? []).includes(host);
  const spelling = candidates ?? true;
  const setOn = (next: boolean) => {
    if (!host || !sites) return;
    setSites(next ? sites.filter((s) => s !== host) : [...sites, host]);
  };

  // Asking the tab takes a moment; showing the wrong screen first would flash.
  if (!place || pro === undefined) return null;

  if (upgrading) {
    // On a site Pebble knows (Slack, Gmail, Zendesk…), a Style for it leads.
    const known = host ? siteOf(host) : null;
    return (
      <main className="relative flex max-h-[600px] w-[340px] flex-col bg-background">
        <UpgradeSheet
          feature={known ? "site-styles" : undefined}
          pitch={known ? sitePitch(known) : undefined}
          onClose={() => setUpgrading(false)}
          then={{ label: "Done", run: () => setUpgrading(false) }}
        />
      </main>
    );
  }

  return (
    <main className="flex w-[340px] flex-col">
      <div className="flex flex-col gap-3 p-3.5 pb-3">
        <header className="flex h-7 items-center justify-between pl-0.5">
          <h1 className="flex items-center gap-2 text-[14px] font-semibold tracking-[-0.01em]">
            <img src="/icon/32.png" alt="" className="size-5" />
            Pebble
            {pro && <ProBadge />}
          </h1>
          <div className="flex items-center gap-2">
            {import.meta.env.DEV && <DevProSwitch />}
            <Button variant="link" size="sm" className="-mr-1 px-1" onClick={() => openSettings()}>
              Settings
            </Button>
          </div>
        </header>

        {works ? (
          <Scene
            before="I want more"
            typed="nolij"
            words={["knowledge", "knowledgeable", "knowledgeably"]}
            reason={!on ? "Off on this site" : !spelling ? "Spelling suggestions are off" : null}
          />
        ) : (
          <Elsewhere place={place} />
        )}

        {/* A local file works, but has no site to turn off. */}
        {host && <SiteRow host={host} icon={icon} on={on} ready={!!sites} onChange={setOn} />}
      </div>

      <div className={cn("flex flex-col border-t border-border px-4 pt-1", pro ? "pb-2" : "pb-1")}>
        <SwitchRow label="Spelling suggestions" hint="On every website" checked={spelling} onChange={setCandidates} />
        <RewritesRow on={rewrites ?? true} onChange={setRewrites} />
        {host && pro && (rewrites ?? true) && <StyleRow host={host} />}
      </div>

      {!pro && (
        <button
          type="button"
          onClick={() => setUpgrading(true)}
          className="group flex items-center gap-3 border-t border-border bg-muted/50 px-4 py-3 text-left transition-[background-color] duration-150 outline-none hover:bg-muted focus-visible:bg-muted dark:bg-white/[0.04] dark:hover:bg-white/[0.07]"
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex items-baseline gap-2">
              <span className="text-[13px] font-medium">Pebble Pro</span>
              <span className="text-[12px] text-muted-foreground tabular-nums">{PRICE} once</span>
            </span>
            <span className="truncate text-[12px] text-muted-foreground">{PRO_PITCH}</span>
          </span>
          <IconArrowRight
            aria-hidden
            className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5"
            stroke={1.75}
          />
        </button>
      )}

      {/* Where to say something's wrong, there whenever the popup is open. */}
      <DiscordLink className="flex items-center gap-2.5 border-t border-border px-4 py-2.5 text-[12.5px] text-muted-foreground transition-[color,background-color] duration-150 outline-none hover:bg-muted hover:text-foreground focus-visible:bg-muted">
        <DiscordMark />
        <span className="flex-1">Something not working? Tell us on Discord</span>
        <IconArrowUpRight aria-hidden className="size-3.5 shrink-0" stroke={1.75} />
      </DiscordLink>
    </main>
  );
}

/** The site, and whether Pebble shows up on it. */
function SiteRow({
  host,
  icon,
  on,
  ready,
  onChange,
}: {
  host: string;
  icon?: string;
  on: boolean;
  ready: boolean;
  onChange: (on: boolean) => void;
}) {
  const [broken, setBroken] = useState(false);
  return (
    <section className="flex h-9 items-center gap-2.5 pl-0.5" aria-labelledby="site-label">
      <span className="grid size-5 shrink-0 place-items-center overflow-hidden rounded-[5px] bg-muted text-muted-foreground">
        {icon && !broken ? (
          <img src={icon} alt="" className="size-4" onError={() => setBroken(true)} />
        ) : (
          <IconWorld className="size-3.5" stroke={1.75} />
        )}
      </span>
      <span id="site-label" title={host} className="min-w-0 flex-1 truncate text-[13.5px] font-medium">
        {host}
      </span>
      <Tabs variant="segment" value={on ? "on" : "off"} onValueChange={(v) => onChange(v === "on")}>
        <TabsList aria-label={`Pebble on ${host}`} className="flex shrink-0 rounded-[9px] bg-muted p-[3px]">
          {(["on", "off"] as const).map((v) => (
            <TabsTrigger
              key={v}
              value={v}
              disabled={!ready}
              className="gap-1.5 rounded-[7px] px-2.5 py-1 text-[12.5px] disabled:pointer-events-none disabled:opacity-50 [&>[data-tabs-label]]:text-foreground"
              indicatorClassName="rounded-[7px] bg-background shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:bg-white/[0.13] dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07),0_1px_2px_rgb(0_0_0/0.4)]"
            >
              <span
                aria-hidden
                className={cn(
                  "size-1.5 rounded-full",
                  v === "on" ? "bg-emerald-500" : "bg-muted-foreground/60",
                  (v === "on") !== on && "opacity-40",
                )}
              />
              {v === "on" ? "On" : "Off"}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </section>
  );
}

function Row({
  label,
  hint,
  htmlFor,
  children,
}: {
  label: ReactNode;
  hint: ReactNode;
  htmlFor?: string;
  children: ReactNode;
}) {
  const Label = htmlFor ? "label" : "div";
  return (
    <div className="flex min-h-[52px] items-center justify-between gap-3 py-2">
      <Label htmlFor={htmlFor} className="flex min-w-0 flex-col">
        <span className="flex items-center gap-1.5 text-[13.5px] font-medium">{label}</span>
        <span className="flex min-w-0 items-center gap-1 text-[12px] text-muted-foreground">{hint}</span>
      </Label>
      {children}
    </div>
  );
}

function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint: ReactNode;
  checked: boolean;
  onChange: (on: boolean) => void;
}) {
  const id = useId();
  return (
    <Row label={label} hint={<span className="truncate">{hint}</span>} htmlFor={id}>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </Row>
  );
}

function RewritesRow({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  const status = useAiStatus();
  const [chargeKey] = useStored(settings.chargeKey);
  const id = useId();
  const hint =
    status === null ? (
      "Checking…"
    ) : status.ready ? (
      <>
        <span className="truncate">{status.model}</span>
        <span aria-hidden>·</span>
        <span className="shrink-0">hold</span>
        <Kbd className="h-[18px] min-w-[18px] px-1 text-[11px]">{chargeKeyLabel(chargeKey ?? "Alt")}</Kbd>
      </>
    ) : (
      <span className="truncate">{status.reason}</span>
    );
  return (
    <Row label="AI rewrites" hint={hint} htmlFor={id}>
      {status && !status.ready && on ? (
        <Button size="sm" variant="outline" onClick={() => openSettings("/ai")}>
          Set up
        </Button>
      ) : (
        <Switch id={id} checked={on} onCheckedChange={onChange} />
      )}
    </Row>
  );
}

const SAME = "__same";

/** Pro: the Style rewrites use on this site. */
function StyleRow({ host }: { host: string }) {
  const [styles] = useStored(settings.styles);
  const [defaultId] = useStored(settings.defaultStyleId);
  const [siteStyles, setSiteStyles] = useStored(settings.siteStyles);
  if (!styles || !siteStyles) return null;

  const fallback = styles.find((s) => s.id === defaultId) ?? styles[0];
  const sameLabel = "As elsewhere";

  const current = styles.some((s) => s.id === siteStyles[host]) ? siteStyles[host] : SAME;
  const items: Record<string, string> = {
    [SAME]: sameLabel,
    ...Object.fromEntries(styles.map((s) => [s.id, s.name || "Untitled"])),
  };
  const choose = (id: string | null) => {
    if (!id) return;
    const next = { ...siteStyles };
    if (id === SAME) delete next[host];
    else next[host] = id;
    setSiteStyles(next);
  };

  return (
    <Row
      label="Style here"
      hint={
        <span className="truncate" title={current === SAME ? undefined : host}>
          {current === SAME ? `${fallback?.name || "Default"}, as elsewhere` : `Only on ${host}`}
        </span>
      }
    >
      <Select value={current} onValueChange={choose} items={items}>
        <SelectTrigger
          size="sm"
          className="max-w-[160px] min-w-[112px] shrink-0 text-[13px]"
          aria-label={`Style on ${host}`}
          title={items[current]}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={SAME}>{sameLabel}</SelectItem>
          {styles.map((s) => (
            <SelectItem key={s.id} value={s.id}>
              <span dir="auto" className="truncate">
                {s.name || "Untitled"}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Row>
  );
}
