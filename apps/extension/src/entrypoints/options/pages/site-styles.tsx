import { IconWorld, IconX } from "@tabler/icons-react";
import { useEffect, useId, useRef, useState } from "react";
import { LockedNote } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { usePro } from "@/lib/pro";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { Group, Row } from "../layout";

export const HOST = /^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/;

/** Pro: a site's own Style, used in place of the default there. */
export function SiteStyles({
  styles,
  focusSite,
  prefill,
}: {
  styles: settings.Style[];
  focusSite?: string;
  prefill?: string;
}) {
  const [map, setMap] = useStored(settings.siteStyles);
  const [fallbackId] = useStored(settings.defaultStyleId);
  const pro = usePro();
  // A site to set up goes in the box, unless it already has its row.
  const [draft, setDraft] = useState("");
  const seeded = useRef(false);
  useEffect(() => {
    if (seeded.current || !map || !prefill) return;
    seeded.current = true;
    if (!(prefill in map)) setDraft(prefill);
  }, [map, prefill]);
  const [error, setError] = useState<string | null>(null);
  const inputId = useId();
  const entries = Object.entries(map ?? {});
  const items = Object.fromEntries(styles.map((s) => [s.id, s.name || "Untitled"]));

  const addSite = () => {
    const host = draft
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/\/.*$/, "");
    if (!HOST.test(host)) return setError("Type a site like app.slack.com");
    const pick = styles.find((s) => s.id !== fallbackId) ?? styles[0];
    if (pick) setMap({ ...map, [host]: map?.[host] ?? pick.id });
    setDraft("");
    setError(null);
  };

  return (
    <Group
      title="Styles per site"
      description="On these sites, rewrites follow their own Style instead of your default."
    >
      {pro === false ? (
        <LockedNote feature="site-styles">
          Pick a Style for any site you write on, and rewrites there use it without switching.
        </LockedNote>
      ) : (
        <>
          {entries.map(([host, id]) => (
            <Row
              key={host}
              label={
                <span className="flex min-w-0 items-center gap-2.5 font-normal">
                  <IconWorld aria-hidden className="size-4 shrink-0 text-muted-foreground" stroke={1.75} />
                  <span className="truncate">{host}</span>
                </span>
              }
              highlighted={host === focusSite}
            >
              <span className="flex items-center gap-1">
                <Select
                  value={styles.some((s) => s.id === id) ? id : (fallbackId ?? "")}
                  onValueChange={(v) => v && setMap({ ...map, [host]: v })}
                  items={items}
                >
                  <SelectTrigger className="w-[180px]" aria-label={`Style on ${host}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {styles.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        <span dir="auto" className="truncate">
                          {s.name || "Untitled"}
                        </span>
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Stop using a Style on ${host}`}
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    const next = { ...map };
                    delete next[host];
                    setMap(next);
                  }}
                >
                  <IconX />
                </Button>
              </span>
            </Row>
          ))}
          <form
            className="flex items-center gap-2 px-4 py-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              addSite();
            }}
          >
            <label htmlFor={inputId} className="sr-only">
              Site
            </label>
            <Input
              id={inputId}
              value={draft}
              placeholder="Add a site, like app.slack.com"
              spellCheck={false}
              autoComplete="off"
              aria-invalid={!!error}
              onChange={(e) => {
                setDraft(e.target.value);
                setError(null);
              }}
              className="flex-1"
            />
            <Button type="submit" variant="outline" disabled={!draft.trim()}>
              Add site
            </Button>
          </form>
          {error && <p className="px-4 pb-3 text-[12.5px] text-destructive">{error}</p>}
        </>
      )}
    </Group>
  );
}
