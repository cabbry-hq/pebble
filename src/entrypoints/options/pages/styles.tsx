import { IconArrowBackUp, IconCheck, IconPlus, IconStar, IconTrash, IconX } from "@tabler/icons-react";
import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useId, useRef, useState } from "react";
import { LockedNote, ProBadge, useUpgrade } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { KeyCaps } from "@/lib/keys";
import { FREE_LIMITS, usePro } from "@/lib/pro";
import { KIND_VOICE } from "@/lib/site-kinds";
import * as settings from "@/lib/storage";
import { updateStored, useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { Group, PageHeader, PANEL, Row } from "../layout";

const route = getRouteApi("/styles");

/** Ready-made Styles, one click to add. */
export const STARTERS: Omit<settings.Style, "id">[] = [
  {
    name: "Professional",
    prompt: "Fix grammar and spelling. Make it clear, confident and professional. Keep it concise and keep my meaning.",
  },
  {
    name: "Casual",
    prompt: "Fix grammar and spelling, but keep it relaxed and conversational, like a quick chat message. Don't make it formal.",
  },
  { name: "Shorter", prompt: "Fix grammar and make it shorter. Cut filler and repetition, but keep every point." },
  { name: "Friendly", prompt: "Fix grammar and make it warm and friendly, without piling on exclamation marks." },
];

const newId = () => crypto.randomUUID().slice(0, 8);

/** A Style's name from its instruction: the first few words, capitalised. */
const nameFrom = (prompt: string) => {
  const words = prompt.trim().replace(/[.!?]+$/, "").split(/\s+/);
  let name = "";
  for (const w of words) {
    if ((name + " " + w).trim().length > 28) break;
    name = (name + " " + w).trim();
  }
  name ||= words[0]!.slice(0, 28);
  return name.charAt(0).toUpperCase() + name.slice(1);
};
/** Typing pauses this long before a Style is saved. */
const SAVE_AFTER_MS = 300;

export function StylesPage() {
  const { site, kind, prompt: offered } = route.useSearch();
  const [styles] = useStored(settings.styles);
  const [defaultId, setDefaultId] = useStored(settings.defaultStyleId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const pro = usePro();
  const upgrade = useUpgrade();
  const all = styles ?? [];
  const selected = all.find((s) => s.id === selectedId) ?? all[0];
  const atLimit = pro === false && all.length >= FREE_LIMITS.styles;
  const fallbackId = defaultId ?? settings.DEFAULT_STYLE_ID;

  const add = (from?: Omit<settings.Style, "id">) => {
    if (atLimit) return upgrade("styles");
    const style = { id: newId(), name: from?.name ?? "New style", prompt: from?.prompt ?? "" };
    void updateStored(settings.styles, (cur) => [...cur, style]);
    setSelectedId(style.id);
  };
  const update = (id: string, patch: Partial<settings.Style>) =>
    void updateStored(settings.styles, (cur) => cur.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  const remove = (id: string) => {
    const left = all.filter((s) => s.id !== id);
    void updateStored(settings.styles, (cur) => cur.filter((s) => s.id !== id));
    if (fallbackId === id) setDefaultId(left[0]?.id ?? settings.DEFAULT_STYLE_ID);
    setSelectedId(left[0]?.id ?? null);
  };
  // A tip sent an instruction over (?prompt=): keep it as a Style once, then drop the param.
  // At the free limit, ask for Pro once and hold on to it; buying then keeps it.
  const took = useRef(false);
  const asked = useRef(false);
  useEffect(() => {
    if (took.current || !offered || styles === undefined || pro === undefined) return;
    if (atLimit) {
      if (!asked.current) upgrade("styles");
      asked.current = true;
      return;
    }
    took.current = true;
    if (!all.some((s) => s.prompt.trim() === offered.trim())) add({ name: nameFrom(offered), prompt: offered });
    history.replaceState(null, "", "#/styles");
  });
  // A tip sent a site and its kind (?site=&kind=): give the site the Style that
  // suits it, adding that Style from the starters if it isn't there yet. The
  // row is highlighted with its select, so another Style is one click away.
  const [siteMap] = useStored(settings.siteStyles);
  const placed = useRef(false);
  useEffect(() => {
    if (placed.current || !site || !kind || !HOST.test(site) || styles === undefined || siteMap === undefined || pro !== true) return;
    placed.current = true;
    history.replaceState(null, "", `#/styles?site=${encodeURIComponent(site)}`);
    if (siteMap[site]) return;
    const wanted = KIND_VOICE[kind].style;
    let id = all.find((s) => s.name === wanted)?.id;
    const starter = STARTERS.find((t) => t.name === wanted);
    if (!id && starter) {
      id = newId();
      const style = { id, ...starter };
      void updateStored(settings.styles, (cur) => [...cur, style]);
    }
    id ??= all.find((s) => s.id !== fallbackId)?.id ?? all[0]?.id;
    if (id) void updateStored(settings.siteStyles, (cur) => ({ ...cur, [site]: id }));
  });
  /** Free: a paused Style takes the place of the last active one that isn't the default. */
  const swapIn = (i: number) => {
    const j = [...Array(FREE_LIMITS.styles).keys()].reverse().find((k) => all[k]?.id !== fallbackId);
    if (j === undefined) return;
    const [a, b] = [all[i]!.id, all[j]!.id];
    void updateStored(settings.styles, (cur) => {
      const x = cur.findIndex((s) => s.id === a);
      const y = cur.findIndex((s) => s.id === b);
      if (x < 0 || y < 0) return cur;
      const next = [...cur];
      [next[x], next[y]] = [next[y]!, next[x]!];
      return next;
    });
  };
  const unusedStarters = STARTERS.filter((t) => !all.some((s) => s.name === t.name));

  return (
    <>
      <PageHeader
        title="Styles"
        action={
          <Button onClick={() => add()} className="rounded-md">
            <IconPlus data-icon="inline-start" stroke={2} />
            New style
            {atLimit && <ProBadge className="-mr-1 ml-0.5 bg-white/15 text-white ring-white/30 dark:text-white" />}
          </Button>
        }
      >
        Standing directions for rewrites. Switch Styles with <KeyCaps hotkey="Tab" className="align-middle" /> in the Composer, or give a site its own.
      </PageHeader>

      <section className="flex flex-col gap-3" aria-label="Your Styles">
        <ul className={PANEL} role="listbox" aria-label="Styles">
          {all.map((style, i) => {
            const locked = pro === false && i >= FREE_LIMITS.styles;
            const isDefault = style.id === fallbackId;
            const active = style.id === selected?.id;
            return (
              <li
                key={style.id}
                role="option"
                aria-selected={active}
                tabIndex={0}
                onClick={() => setSelectedId(style.id)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setSelectedId(style.id))}
                className={cn(
                  "relative flex cursor-pointer items-center gap-3 px-4 py-3 outline-none transition-[background-color] duration-150",
                  "hover:bg-foreground/[0.025] focus-visible:bg-foreground/[0.04]",
                  active && "bg-primary/[0.05] hover:bg-primary/[0.06] dark:bg-primary/[0.1]",
                )}
              >
                {/* The selected row's mark, inside the panel's edge. */}
                <span
                  aria-hidden
                  className={cn(
                    "absolute inset-y-2 left-0 w-0.5 rounded-full bg-primary transition-opacity duration-150",
                    active ? "opacity-100" : "opacity-0",
                  )}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-center gap-2 text-[13.5px] font-medium">
                    {style.name || "Untitled"}
                    {isDefault && style.name !== "Default" && (
                      <span className="rounded-[5px] bg-foreground/[0.06] px-1.5 py-px text-[11px] font-medium text-muted-foreground">
                        Default
                      </span>
                    )}
                    {locked && (
                      <>
                        <span className="rounded-[5px] bg-foreground/[0.06] px-1.5 py-px text-[12px] font-medium text-foreground/70">
                          Paused on free
                        </span>
                        <button
                          type="button"
                          onClick={(e) => (e.stopPropagation(), swapIn(i))}
                          onKeyDown={(e) => e.stopPropagation()}
                          className="rounded-sm text-[12px] font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring dark:text-[oklch(0.78_0.12_256)]"
                        >
                          Use instead
                        </button>
                      </>
                    )}
                  </span>
                  <span className="truncate text-[12.5px] text-muted-foreground">
                    {style.prompt.trim() || "No directions yet"}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
        {unusedStarters.length > 0 && !atLimit && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[12.5px] text-muted-foreground">Start from</span>
            {unusedStarters.map((t) => (
              <button
                key={t.name}
                type="button"
                onClick={() => add(t)}
                className="flex h-7 items-center gap-1 rounded-md border border-border bg-card px-2.5 text-[12.5px] font-medium outline-none transition-[background-color,border-color] duration-150 hover:border-foreground/20 hover:bg-foreground/[0.03] focus-visible:ring-2 focus-visible:ring-ring"
              >
                <IconPlus className="size-3.5 text-muted-foreground" stroke={2} />
                {t.name}
              </button>
            ))}
          </div>
        )}
        {pro === false && (
          <p className="text-[12.5px] text-muted-foreground">
            {Math.min(all.length, FREE_LIMITS.styles)} of {FREE_LIMITS.styles} free Styles used.
            {all.length > FREE_LIMITS.styles && " Use a paused one instead of another, or "}
            {all.length > FREE_LIMITS.styles ? "" : " "}
            <button
              type="button"
              onClick={() => upgrade("styles")}
              className="rounded-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring dark:text-[oklch(0.78_0.12_256)]"
            >
              {all.length > FREE_LIMITS.styles ? "get Pro" : "Unlimited with Pro"}
            </button>
            {all.length > FREE_LIMITS.styles && "."}
          </p>
        )}
      </section>

      {selected && (
        <StyleEditor
          key={selected.id}
          style={selected}
          isDefault={selected.id === fallbackId}
          canDelete={all.length > 1}
          // Free: a paused Style can't be the default; rewrites wouldn't use it.
          canBeDefault={pro !== false || all.indexOf(selected) < FREE_LIMITS.styles}
          onChange={(patch) => update(selected.id, patch)}
          onMakeDefault={() => setDefaultId(selected.id)}
          onDelete={() => remove(selected.id)}
        />
      )}

      <SiteStyles styles={all} focusSite={site} prefill={kind ? undefined : site} />
    </>
  );
}

function StyleEditor({
  style,
  isDefault,
  canDelete,
  canBeDefault,
  onChange,
  onMakeDefault,
  onDelete,
}: {
  style: settings.Style;
  isDefault: boolean;
  canDelete: boolean;
  canBeDefault: boolean;
  onChange: (patch: Partial<settings.Style>) => void;
  onMakeDefault: () => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState<settings.Style | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const value = draft ?? style;
  const nameId = useId();
  const save = (next: settings.Style) => {
    setDraft(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      onChange({ name: next.name, prompt: next.prompt });
      setDraft(null);
    }, SAVE_AFTER_MS);
  };
  // Leaving the page (or this Style) mid-pause still saves.
  const latest = useRef({ draft, onChange });
  latest.current = { draft, onChange };
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      const { draft: d, onChange: save } = latest.current;
      if (d) save({ name: d.name, prompt: d.prompt });
    },
    [],
  );
  const isOriginal = style.id === settings.DEFAULT_STYLE_ID;

  return (
    <Group title={value.name || "Untitled"} description="Directions the model follows for every rewrite in this Style.">
      <Row htmlFor={nameId} label="Name">
        <Input
          id={nameId}
          value={value.name}
          maxLength={32}
          onChange={(e) => save({ ...value, name: e.target.value })}
          className="w-[220px]"
        />
      </Row>
      <div className="flex flex-col">
        <Textarea
          aria-label={`Directions for ${value.name || "this Style"}`}
          value={value.prompt}
          placeholder="For example: Fix grammar. Keep it short and friendly."
          onChange={(e) => save({ ...value, prompt: e.target.value })}
          className={cn(
            "min-h-[180px] resize-none rounded-none border-0 bg-transparent px-4 py-3.5 text-[14px] leading-6 shadow-none",
            "focus-visible:ring-0 dark:bg-transparent",
          )}
        />
        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2 text-[12px] text-muted-foreground">
          <span className="flex items-center gap-2">
            <span aria-live="polite">{draft ? "Saving…" : "Saved"}</span>
            {isDefault && (
              <span className="flex items-center gap-1 text-foreground/70 before:mr-1 before:text-muted-foreground before:content-['·']">
                <IconCheck className="size-3.5" stroke={2} /> Your default
              </span>
            )}
          </span>
          <span className="-mr-3 flex items-center gap-1">
            {isOriginal && (
              <Button
                variant="ghost"
                size="sm"
                disabled={value.prompt === settings.DEFAULT_SYSTEM_PROMPT}
                onClick={() => save({ ...value, prompt: settings.DEFAULT_SYSTEM_PROMPT })}
              >
                <IconArrowBackUp data-icon="inline-start" /> Reset
              </Button>
            )}
            {!isDefault && canBeDefault && (
              <Button variant="ghost" size="sm" onClick={onMakeDefault}>
                <IconStar data-icon="inline-start" /> Make default
              </Button>
            )}
            {canDelete && !isDefault && (
              <Button variant="ghost" size="sm" className="hover:text-destructive" onClick={onDelete}>
                <IconTrash data-icon="inline-start" /> Delete
              </Button>
            )}
          </span>
        </div>
      </div>
    </Group>
  );
}

const HOST = /^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/;

/** Pro: a site's own Style, used in place of the default there. */
function SiteStyles({ styles, focusSite, prefill }: { styles: settings.Style[]; focusSite?: string; prefill?: string }) {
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
    const host = draft.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!HOST.test(host)) return setError("Type a site like app.slack.com");
    const pick = styles.find((s) => s.id !== fallbackId) ?? styles[0];
    if (pick) setMap({ ...(map ?? {}), [host]: map?.[host] ?? pick.id });
    setDraft("");
    setError(null);
  };

  return (
    <Group
      title={
        <>
          Styles per site
        </>
      }
      description="On these sites, rewrites use their own Style instead of the default."
    >
      {pro === false ? (
        <LockedNote feature="site-styles">Slack casual, LinkedIn polished, set once.</LockedNote>
      ) : (
        <>
          {entries.map(([host, id]) => (
            <Row key={host} label={<span className="font-normal tabular-nums">{host}</span>} highlighted={host === focusSite}>
              <span className="flex items-center gap-1">
                <Select value={styles.some((s) => s.id === id) ? id : (fallbackId ?? "")} onValueChange={(v) => v && setMap({ ...(map ?? {}), [host]: v })} items={items}>
                  <SelectTrigger className="w-[180px]" aria-label={`Style on ${host}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {styles.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name || "Untitled"}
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
                    const next = { ...(map ?? {}) };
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
