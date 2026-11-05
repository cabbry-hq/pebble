import { browser } from "#imports";
import { IconSettings } from "@tabler/icons-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Switch } from "@/components/ui/switch";
import { request, type AiStatus } from "@/lib/messages";
import * as settings from "@/lib/storage";
import { KeyCaps } from "@/lib/keys";
import { useStored } from "@/lib/use-stored";

const isMac = navigator.platform.startsWith("Mac");
const KEY_LABEL: Record<settings.ChargeKey, string> = {
  Alt: isMac ? "⌥" : "Alt",
  AltRight: isMac ? "Right ⌥" : "Right Alt",
  Control: isMac ? "⌃" : "Ctrl",
};

export default function App() {
  const [host, setHost] = useState<string | null>(null);
  const [sites, setSites] = useStored(settings.disabledSites);
  const [chargeKey] = useStored(settings.chargeKey);
  const [candidates, setCandidates] = useStored(settings.candidatesEnabled);
  const [rewrites, setRewrites] = useStored(settings.rewritesEnabled);
  const [status, setStatus] = useState<AiStatus | null>(null);

  useEffect(() => {
    void browser.tabs.query({ active: true, currentWindow: true }).then(([tab]) => {
      try {
        const url = new URL(tab?.url ?? "");
        setHost(url.protocol.startsWith("http") ? url.hostname : null);
      } catch {
        setHost(null);
      }
    });
    void request("ai:status", null).then(setStatus).catch(() => setStatus(null));
  }, []);

  const on = host ? !(sites ?? []).includes(host) : false;

  return (
    <main className="flex w-[320px] flex-col gap-3 p-3">
      <header className="flex items-center justify-between px-1">
        <h1 className="text-[15px] font-semibold tracking-[-0.01em]">Dyslexia</h1>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Settings"
          onClick={() => {
            void browser.runtime.openOptionsPage();
            window.close();
          }}
        >
          <IconSettings />
        </Button>
      </header>

      <div className="flex flex-col divide-y divide-border overflow-hidden rounded-2xl bg-card ring-1 ring-foreground/[0.07]">
        <label className="flex items-center justify-between gap-3 px-3.5 py-3">
          <span className="flex min-w-0 flex-col">
            <span className="text-[14px] font-medium">On this site</span>
            <span className="truncate text-[12px] text-muted-foreground">{host ?? "Not available on this page"}</span>
          </span>
          <Switch
            checked={on}
            disabled={!host || !sites}
            onCheckedChange={(checked) => {
              if (!host || !sites) return;
              setSites(checked ? sites.filter((s) => s !== host) : [...sites, host]);
            }}
          />
        </label>

        <label className="flex items-center justify-between gap-3 px-3.5 py-3">
          <span className="flex min-w-0 flex-col">
            <span className="text-[14px] font-medium">Spelling suggestions</span>
            <span className="truncate text-[12px] text-muted-foreground">Under the word you're typing</span>
          </span>
          <Switch checked={candidates ?? true} onCheckedChange={setCandidates} />
        </label>

        <div className="flex items-center justify-between gap-3 px-3.5 py-3">
          <label htmlFor="popup-ai" className="flex min-w-0 flex-col">
            <span className="text-[14px] font-medium">AI rewrites</span>
            <span className="flex items-center gap-1.5 truncate text-[12px] text-muted-foreground">
              {status && (
                <span aria-hidden className={`size-1.5 shrink-0 rounded-full ${status.ready ? "bg-emerald-500" : "bg-amber-500"}`} />
              )}
              {status === null ? "Checking…" : status.ready ? status.model : status.reason}
            </span>
          </label>
          {status && !status.ready && rewrites !== false ? (
            <Button
              size="sm"
              onClick={() => {
                void browser.runtime.openOptionsPage();
                window.close();
              }}
            >
              Set up
            </Button>
          ) : (
            <Switch id="popup-ai" checked={rewrites ?? true} onCheckedChange={setRewrites} />
          )}
        </div>
      </div>

      <p className="px-1 text-[12px] leading-5 text-muted-foreground">
        Hold <Kbd>{KEY_LABEL[chargeKey ?? "Alt"]}</Kbd> in any text box to rewrite it. Press <KeyCaps hotkey="Tab" /> to pick a
        spelling.
      </p>
    </main>
  );
}
