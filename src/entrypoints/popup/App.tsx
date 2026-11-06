import { browser } from "#imports";
import { IconSettings } from "@tabler/icons-react";
import { useEffect, useId, useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Switch } from "@/components/ui/switch";
import { useAiStatus } from "@/lib/ai/use-ai-status";
import { type Place, placeOf } from "@/lib/here";
import { chargeKeyLabel } from "@/lib/keys";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { Elsewhere } from "./Elsewhere";

const openSettings = () => {
  void browser.runtime.openOptionsPage();
  window.close();
};

export default function App() {
  const [place, setPlace] = useState<Place | undefined>(undefined);
  const [sites, setSites] = useStored(settings.disabledSites);
  const [chargeKey] = useStored(settings.chargeKey);
  const [candidates, setCandidates] = useStored(settings.candidatesEnabled);
  const [rewrites, setRewrites] = useStored(settings.rewritesEnabled);
  const status = useAiStatus();
  const spellingId = useId();
  const aiId = useId();

  useEffect(() => {
    void browser.tabs
      .query({ active: true, currentWindow: true })
      .then(([tab]) => placeOf(tab ?? {}))
      .then(setPlace);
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
  if (!place) return null;

  return (
    <main className="flex w-[320px] flex-col gap-3 p-3.5">
      <header className="flex items-center justify-between pl-0.5">
        <h1 className="flex items-center gap-2 text-[14px] font-semibold tracking-[-0.01em]">
          <img src="/icon/32.png" alt="" className="size-5" />
          Pebble
        </h1>
        <Button variant="ghost" size="icon-sm" aria-label="Settings" className="-mr-1 text-muted-foreground" onClick={openSettings}>
          <IconSettings stroke={1.75} />
        </Button>
      </header>

      {works ? (
        <Stage live={on && spelling} reason={!on ? "Off on this site" : !spelling ? "Spelling suggestions are off" : null} />
      ) : (
        <Elsewhere place={place} />
      )}

      {/* A local file works, but has no site to turn off. */}
      {host && (
        <section className="flex flex-col gap-1.5" aria-labelledby="site-label">
          <span id="site-label" className="truncate px-0.5 text-[12px] text-muted-foreground">
            On <span className="font-medium text-foreground">{host}</span>
          </span>
          <Tabs variant="segment" value={on ? "on" : "off"} onValueChange={(v) => setOn(v === "on")}>
            <TabsList aria-labelledby="site-label" className="flex w-full rounded-xl bg-muted p-[3px] *:flex-1">
              <TabsTrigger
                value="on"
                disabled={!sites}
                className={SEGMENT}
                indicatorClassName={cn(INDICATOR, "bg-emerald-700")}
              >
                On here
              </TabsTrigger>
              <TabsTrigger
                value="off"
                disabled={!sites}
                className={SEGMENT}
                indicatorClassName={cn(INDICATOR, "bg-red-600")}
              >
                Off here
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </section>
      )}

      <div className={cn("flex flex-col gap-3 px-0.5 pt-1", !works && "border-t border-border pt-3.5")}>
        <div className="flex items-center justify-between gap-3">
          <label htmlFor={spellingId} className="flex min-w-0 flex-col">
            <span className="text-[13.5px] font-medium">Spelling suggestions</span>
            <span className="truncate text-[12px] text-muted-foreground">While you type</span>
          </label>
          <Switch id={spellingId} checked={spelling} onCheckedChange={setCandidates} />
        </div>

        <div className="flex items-center justify-between gap-3">
          <label htmlFor={aiId} className="flex min-w-0 flex-col">
            <span className="text-[13.5px] font-medium">AI rewrites</span>
            <span className="flex min-w-0 items-center gap-1 text-[12px] text-muted-foreground">
              {status === null ? (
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
              )}
            </span>
          </label>
          {status && !status.ready && rewrites !== false ? (
            <Button size="sm" onClick={openSettings}>
              Set up
            </Button>
          ) : (
            <Switch id={aiId} checked={rewrites ?? true} onCheckedChange={setRewrites} />
          )}
        </div>
      </div>
    </main>
  );
}

const SEGMENT = "flex-1 w-full rounded-[9px] py-[7px] text-[12.5px] disabled:pointer-events-none disabled:opacity-50";
const INDICATOR = "rounded-[9px] shadow-[0_1px_2px_rgb(0_0_0/0.18)]";

/**
 * A still of the Island on a typo, so the popup shows what Pebble does rather
 * than describing it. It dims when Pebble won't show up here.
 */
function Stage({ live, reason }: { live: boolean; reason: string | null }) {
  return (
    <div aria-hidden className="flex h-[112px] flex-col gap-2.5 rounded-[18px] bg-muted px-3.5 pt-4">
      <p className="text-[15px] leading-5">
        I want more{" "}
        <span
          className={cn(
            "border-b-2 transition-[border-color] duration-200",
            live ? "border-primary" : "border-transparent",
          )}
        >
          nolij
        </span>
        <span className="ml-px inline-block h-[17px] w-[1.5px] translate-y-[3px] bg-foreground" />
      </p>
      <div className="relative">
        <div
          className={cn(
            "flex h-10 w-fit items-center gap-0.5 rounded-full bg-card p-0.5 shadow-[0_8px_20px_-6px_rgb(0_0_0/0.2),0_1px_3px_rgb(0_0_0/0.1)] ring-1 ring-foreground/[0.08]",
            "origin-top-left transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]",
            live ? "opacity-100" : "translate-y-1 scale-[0.97] opacity-0",
          )}
        >
          <Candidate n={1} word="knowledge" picked />
          <Candidate n={2} word="knowledgeable" />
        </div>
        <span
          className={cn(
            "absolute top-2.5 left-0.5 text-[12.5px] text-muted-foreground transition-opacity duration-200",
            !live && reason ? "opacity-100" : "opacity-0",
          )}
        >
          {reason}
        </span>
      </div>
    </div>
  );
}

function Candidate({ n, word, picked }: { n: number; word: string; picked?: boolean }) {
  return (
    <span
      className={cn(
        "flex h-9 items-baseline gap-1.5 rounded-full px-3 pt-[11px] leading-none",
        picked && "bg-primary text-white",
      )}
    >
      <span className={cn("text-[11px] tabular-nums", picked ? "text-white/80" : "text-muted-foreground/75")}>{n}</span>
      <span className="text-[15px]">{word}</span>
    </span>
  );
}
