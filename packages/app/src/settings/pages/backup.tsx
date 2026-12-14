import { IconAlertCircle, IconDownload, IconLoader2, IconRefresh, IconUpload } from "@tabler/icons-react";
import { useId, useRef, useState } from "react";
import { LockedNote } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { describeBackup, makeBackup, parseBackup, PORTABLE_KEYS, type BackupFile } from "@/lib/backup";
import { browserName, host } from "@/lib/host";
import { request } from "@/lib/messages";
import { usePro } from "@/lib/pro";
import * as settings from "@/lib/storage";
import { syncState } from "@/lib/sync-state";
import { useStored } from "@/lib/use-stored";
import { Group, PageHeader, Row } from "../layout";

export function BackupPage() {
  return (
    <>
      <PageHeader title="Backup & sync">
        Keep your words, Styles and Snippets safe, and the same on every computer.
      </PageHeader>
      <SyncGroup />
      <FileGroup />
    </>
  );
}

const ago = (at: number) => {
  const s = Math.round((Date.now() - at) / 1000);
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(at).toLocaleDateString(undefined, { month: "short", day: "numeric" });
};

function SyncGroup() {
  const pro = usePro();
  const [enabled, setEnabled] = useStored(settings.syncEnabled);
  const [state] = useStored(syncState);
  const [syncing, setSyncing] = useState(false);
  const switchId = useId();
  const name = browserName();
  const on = !!pro && !!enabled;

  const status = !on
    ? "Off"
    : state?.error
      ? null
      : state?.at
        ? `Synced ${ago(state.at)}`
        : "Waiting for the first sync";

  return (
    <Group
      title="Sync"
      description={`Through your ${name} sign-in. No Pebble account, and nothing passes through a Pebble server.`}
    >
      {pro === false ? (
        <LockedNote feature="sync">Words, Styles and Snippets on every {name} you use.</LockedNote>
      ) : (
        <>
          <Row
            htmlFor={switchId}
            label={`Sync across ${name}`}
            hint={`Words, Styles and Snippets, the same on every ${name} you sign in to. Needs ${name} sync on for ${name === "Firefox" ? "add-ons" : "extensions"}.`}
          >
            <Switch id={switchId} checked={on} onCheckedChange={setEnabled} />
          </Row>
          {on && (
            <Row
              label={
                state?.error ? (
                  <span className="flex items-center gap-1.5 text-destructive">
                    <IconAlertCircle className="size-4" stroke={1.75} /> {state.error}
                  </span>
                ) : (
                  <span className="font-normal text-muted-foreground" aria-live="polite">
                    {status}
                  </span>
                )
              }
            >
              <Button
                size="sm"
                variant="outline"
                disabled={syncing}
                onClick={async () => {
                  setSyncing(true);
                  await request("sync:now", null).finally(() => setSyncing(false));
                }}
              >
                {syncing ? (
                  <IconLoader2 data-icon="inline-start" className="animate-spin" />
                ) : (
                  <IconRefresh data-icon="inline-start" />
                )}
                Sync now
              </Button>
            </Row>
          )}
        </>
      )}
    </Group>
  );
}

/**
 * Save the backup: through the host's Save dialog on desktop (a webview's
 * download goes nowhere on a Mac), else as the browser's download. False when
 * the writer cancelled.
 */
async function download(file: BackupFile): Promise<boolean> {
  const name = `pebble-backup-${file.exportedAt.slice(0, 10)}.json`;
  const text = JSON.stringify(file, null, 2);
  const h = host();
  if (h.saveFile) return h.saveFile(name, text);
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return true;
}

/** Free for everyone: one file out, one file in. */
function FileGroup() {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<BackupFile | null>(null);
  const [message, setMessage] = useState<{ kind: "error" | "done"; text: string } | null>(null);
  const [exported, setExported] = useState<{ kind: "error" | "done"; text: string } | null>(null);

  const exportNow = async () => {
    const stored = await host().storage.get(PORTABLE_KEYS);
    setMessage(null);
    try {
      setExported((await download(makeBackup(stored))) && host().saveFile ? { kind: "done", text: "Saved." } : null);
    } catch (e) {
      setExported({ kind: "error", text: e instanceof Error ? e.message : String(e) });
    }
  };
  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      setPending(parseBackup(await file.text()));
      setMessage(null);
    } catch (e) {
      setPending(null);
      setMessage({ kind: "error", text: e instanceof Error ? e.message : "That file couldn't be read." });
    }
  };
  const restore = async () => {
    if (!pending) return;
    await host().storage.set(pending.data);
    setMessage({ kind: "done", text: `Restored ${describeBackup(pending).toLowerCase()}.` });
    setPending(null);
  };

  return (
    <Group
      title="Backup file"
      description="A file with your words, Styles, Snippets and settings. Sign-ins and keys stay out of it."
    >
      <Row
        label="Export"
        hint={
          exported ? (
            <span className={exported.kind === "error" ? "text-destructive" : undefined} aria-live="polite">
              {exported.text}
            </span>
          ) : (
            "Save a copy to your computer."
          )
        }
      >
        <Button size="sm" variant="outline" onClick={() => void exportNow()}>
          <IconDownload data-icon="inline-start" /> Export
        </Button>
      </Row>
      {pending ? (
        <div
          className="flex flex-col gap-3 bg-primary/[0.04] px-4 py-3.5 dark:bg-primary/[0.08]"
          role="alertdialog"
          aria-labelledby="restore-title"
        >
          <div className="flex flex-col gap-0.5">
            <span id="restore-title" className="text-[13.5px] font-medium">
              Restore this backup?
            </span>
            <span className="text-[12.5px] text-muted-foreground">
              {describeBackup(pending)}
              {pending.exportedAt &&
                `, from ${new Date(pending.exportedAt).toLocaleDateString(undefined, { dateStyle: "medium" })}`}
              . It replaces what's here now.
            </span>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void restore()}>
              Restore
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPending(null)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <Row
          label="Import"
          hint={
            message ? (
              <span className={message.kind === "error" ? "text-destructive" : undefined} aria-live="polite">
                {message.text}
              </span>
            ) : (
              "Bring settings back from a backup file."
            )
          }
        >
          <Button size="sm" variant="outline" onClick={() => input.current?.click()}>
            <IconUpload data-icon="inline-start" /> Import
          </Button>
          <input
            ref={input}
            type="file"
            accept="application/json,.json"
            className="sr-only"
            tabIndex={-1}
            aria-hidden
            onChange={(e) => {
              void choose(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </Row>
      )}
    </Group>
  );
}
