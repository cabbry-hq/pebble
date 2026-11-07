import {
  IconArrowBackUp,
  IconPlayerPause,
  IconPlus,
  IconStar,
  IconStarFilled,
  IconTrash,
  IconWorld,
  IconX,
} from "@tabler/icons-react";
import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { LockedNote, ProBadge, useUpgrade } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { KeyCaps } from "@/lib/keys";
import { FREE_LIMITS, usePro } from "@/lib/pro";
import { KIND_VOICE } from "@/lib/site-kinds";
import * as settings from "@/lib/storage";
import { STYLE_NAME_MAX } from "@/lib/style-name";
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
    prompt:
      "Fix grammar and spelling, but keep it relaxed and conversational, like a quick chat message. Don't make it formal.",
  },
  { name: "Shorter", prompt: "Fix grammar and make it shorter. Cut filler and repetition, but keep every point." },
  { name: "Friendly", prompt: "Fix grammar and make it warm and friendly, without piling on exclamation marks." },
];

const newId = () => crypto.randomUUID().slice(0, 8);

/** A Style's name from its instruction: the first few words, capitalised. */
const nameFrom = (prompt: string) => {
  const words = prompt
    .trim()
    .replace(/[.!?]+$/, "")
    .split(/\s+/);
  let name = "";
  for (const w of words) {
    if ((name + " " + w).trim().length > 28) break;
    name = (name + " " + w).trim();
  }
  name ||= words[0].slice(0, 28);
  return name.charAt(0).toUpperCase() + name.slice(1);
};
/**
 * `name`, or "name 2", "name 3"… when a Style already has it, so a Style you
 * add never shares a name in the Island's menu. Renaming one to a taken name
 * is left to you.
 */
const unusedName = (name: string, all: settings.Style[]) => {
  const taken = new Set(all.map((s) => s.name.trim().toLowerCase()));
  let next = name;
  for (let n = 2; taken.has(next.toLowerCase()); n++) next = `${name} ${n}`;
  return next;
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
  const atLimit = pro === false && all.length >= FREE_LIMITS.styles;
  const fallbackId = defaultId ?? settings.DEFAULT_STYLE_ID;
  // Opens on the Style rewrites follow, the one you most likely came to change.
  const selected = all.find((s) => s.id === selectedId) ?? all.find((s) => s.id === fallbackId) ?? all[0];

  const add = (from?: Omit<settings.Style, "id">) => {
    if (atLimit) return upgrade("styles");
    const style = { id: newId(), name: from?.name ?? "New style", prompt: from?.prompt ?? "" };
    void updateStored(settings.styles, (cur) => [...cur, { ...style, name: unusedName(style.name, cur) }]);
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
    if (
      placed.current ||
      !site ||
      !kind ||
      !HOST.test(site) ||
      styles === undefined ||
      siteMap === undefined ||
      pro !== true
    )
      return;
    placed.current = true;
    history.replaceState(null, "", `#/styles?site=${encodeURIComponent(site)}`);
    if (siteMap[site]) return;
    const wanted = KIND_VOICE[kind].style;
    const have = all.find((s) => s.name === wanted)?.id;
    const starter = STARTERS.find((t) => t.name === wanted);
    const added = !have && starter ? { id: newId(), ...starter } : undefined;
    if (added) void updateStored(settings.styles, (cur) => [...cur, added]);
    const id = have ?? added?.id ?? all.find((s) => s.id !== fallbackId)?.id ?? all[0]?.id;
    if (id) void updateStored(settings.siteStyles, (cur) => ({ ...cur, [site]: id }));
  });
  /** Free: a paused Style takes the place of the last active one that isn't the default. */
  const swapIn = (i: number) => {
    const j = [...Array(FREE_LIMITS.styles).keys()].reverse().find((k) => all[k]?.id !== fallbackId);
    if (j === undefined) return;
    const [a, b] = [all[i].id, all[j].id];
    void updateStored(settings.styles, (cur) => {
      const x = cur.findIndex((s) => s.id === a);
      const y = cur.findIndex((s) => s.id === b);
      if (x < 0 || y < 0) return cur;
      const next = [...cur];
      [next[x], next[y]] = [next[y], next[x]];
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
        Standing directions for rewrites. Switch Styles with <KeyCaps hotkey="Tab" className="align-middle" /> in the
        Composer, or give a site its own.
      </PageHeader>

      {/* Which Style: a chip each, then starters to add. The card below edits the chosen one. */}
      <section className="flex flex-col gap-3">
        <div role="group" aria-label="Your Styles" className="flex flex-wrap items-center gap-1.5">
          {all.map((style, i) => {
            const locked = pro === false && i >= FREE_LIMITS.styles;
            const isDefault = style.id === fallbackId;
            const active = style.id === selected?.id;
            return (
              <button
                key={style.id}
                type="button"
                aria-pressed={active}
                aria-controls="style-editor"
                onClick={() => setSelectedId(style.id)}
                className={cn(
                  "flex h-8 max-w-[220px] items-center gap-1.5 rounded-full px-3 text-[13px] font-medium outline-none",
                  "transition-[background-color,color,box-shadow] duration-150 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                  active
                    ? "bg-primary text-primary-foreground"
                    : "bg-card text-foreground ring-1 ring-border hover:bg-foreground/[0.035]",
                  locked && !active && "text-muted-foreground",
                )}
              >
                {isDefault && (
                  <IconStarFilled
                    aria-label="Default"
                    className={cn(
                      "size-3 shrink-0",
                      active ? "text-white/85" : "text-primary dark:text-[oklch(0.8_0.11_256)]",
                    )}
                  />
                )}
                {locked && <IconPlayerPause aria-label="Paused" className="size-3.5 shrink-0" stroke={2} />}
                <span className="truncate">{style.name || "Untitled"}</span>
              </button>
            );
          })}
          {!atLimit &&
            unusedStarters.map((t) => (
              <button
                key={t.name}
                type="button"
                title={`Add the ${t.name} Style`}
                onClick={() => add(t)}
                className="flex h-8 items-center gap-1 rounded-full border border-dashed border-foreground/20 px-3 text-[13px] text-muted-foreground transition-[border-color,color] duration-150 outline-none hover:border-foreground/35 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <IconPlus className="size-3.5" stroke={2} />
                {t.name}
              </button>
            ))}
        </div>

        {selected && (
          <StyleEditor
            key={selected.id}
            style={selected}
            isDefault={selected.id === fallbackId}
            canDelete={all.length > 1}
            locked={pro === false && all.indexOf(selected) >= FREE_LIMITS.styles}
            onChange={(patch) => update(selected.id, patch)}
            onMakeDefault={() => setDefaultId(selected.id)}
            onDelete={() => remove(selected.id)}
            onUseInstead={() => swapIn(all.indexOf(selected))}
          />
        )}

        {pro === false && (
          <p className="text-[12.5px] text-muted-foreground">
            {Math.min(all.length, FREE_LIMITS.styles)} of {FREE_LIMITS.styles} free Styles used.{" "}
            <button
              type="button"
              onClick={() => upgrade("styles")}
              className="rounded-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring dark:text-[oklch(0.78_0.12_256)]"
            >
              Unlimited with Pro
            </button>
          </p>
        )}
      </section>

      <SiteStyles styles={all} focusSite={site} prefill={kind ? undefined : site} />
    </>
  );
}

function StyleEditor({
  style,
  isDefault,
  canDelete,
  locked,
  onChange,
  onMakeDefault,
  onDelete,
  onUseInstead,
}: {
  style: settings.Style;
  isDefault: boolean;
  canDelete: boolean;
  /** Free, past the limit: rewrites don't use it, and it can't be the default. */
  locked: boolean;
  onChange: (patch: Partial<settings.Style>) => void;
  onMakeDefault: () => void;
  onDelete: () => void;
  onUseInstead: () => void;
}) {
  const [draft, setDraft] = useState<settings.Style | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const value = draft ?? style;
  const save = (next: settings.Style) => {
    setDraft(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      onChange({ name: next.name, prompt: next.prompt });
      setDraft(null);
    }, SAVE_AFTER_MS);
  };
  // Leaving the page (or this Style) mid-pause still saves.
  const flush = useEffectEvent(() => {
    window.clearTimeout(timer.current);
    if (draft) onChange({ name: draft.name, prompt: draft.prompt });
  });
  useEffect(() => () => flush(), []);
  const isOriginal = style.id === settings.DEFAULT_STYLE_ID;

  return (
    <div id="style-editor" className={PANEL}>
      {/* The name is the card's title, edited in place; what the Style is to you sits beside it. */}
      <div className="flex items-center gap-2 py-2 pr-2 pl-2">
        <input
          aria-label="Style name"
          value={value.name}
          maxLength={STYLE_NAME_MAX}
          placeholder="Name this Style"
          spellCheck={false}
          onChange={(e) => save({ ...value, name: e.target.value })}
          className={cn(
            "h-9 min-w-0 flex-1 rounded-md bg-transparent px-2 text-[15px] font-semibold tracking-[-0.01em] outline-none",
            "transition-[background-color] duration-150 placeholder:font-normal placeholder:text-muted-foreground",
            "hover:bg-foreground/[0.035] focus-visible:bg-foreground/[0.035] focus-visible:ring-2 focus-visible:ring-ring",
          )}
        />
        {isDefault ? (
          <span className="flex h-7 shrink-0 items-center gap-1 rounded-full bg-primary/[0.09] px-2.5 text-[12px] font-medium text-primary dark:bg-primary/[0.18] dark:text-[oklch(0.8_0.11_256)]">
            <IconStarFilled className="size-3" /> Your default
          </span>
        ) : (
          !locked && (
            <Button variant="outline" size="sm" onClick={onMakeDefault}>
              <IconStar data-icon="inline-start" /> Make default
            </Button>
          )
        )}
        {canDelete && !isDefault && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Delete ${value.name || "this Style"}`}
            className="text-muted-foreground hover:text-destructive"
            onClick={onDelete}
          >
            <IconTrash />
          </Button>
        )}
      </div>
      {locked && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 bg-muted/55 px-4 py-2.5 text-[12.5px] text-muted-foreground dark:bg-foreground/[0.025]">
          <IconPlayerPause className="size-3.5 shrink-0" stroke={2} />
          <span>Paused on free, so rewrites don&apos;t use it.</span>
          <button
            type="button"
            onClick={onUseInstead}
            className="rounded-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring dark:text-[oklch(0.78_0.12_256)]"
          >
            Use it instead of another
          </button>
        </div>
      )}
      <Textarea
        aria-label={`Directions for ${value.name || "this Style"}`}
        value={value.prompt}
        placeholder="For example: Fix grammar. Keep it short and friendly."
        onChange={(e) => save({ ...value, prompt: e.target.value })}
        className={cn(
          "min-h-[200px] resize-none rounded-none border-0 bg-transparent px-4 py-3.5 text-[14px] leading-6 shadow-none",
          "focus-visible:ring-0 dark:bg-transparent",
        )}
      />
      <div className="flex min-h-10 items-center justify-between gap-3 px-4 py-1.5 text-[12px] text-muted-foreground">
        <span className="min-w-0 text-pretty">
          <span aria-live="polite" className="text-foreground/70">
            {draft ? "Saving…" : "Saved"}
          </span>
          <span className="hidden sm:inline"> · An instruction you type in the Composer is added on top.</span>
        </span>
        {isOriginal && (
          <Button
            variant="ghost"
            size="sm"
            className="-mr-2.5 shrink-0"
            disabled={value.prompt === settings.DEFAULT_SYSTEM_PROMPT}
            onClick={() => save({ ...value, prompt: settings.DEFAULT_SYSTEM_PROMPT })}
          >
            <IconArrowBackUp data-icon="inline-start" /> Reset
          </Button>
        )}
      </div>
    </div>
  );
}

const HOST = /^(?=.{1,253}$)([a-z0-9-]+\.)+[a-z]{2,}$/;

/** Pro: a site's own Style, used in place of the default there. */
function SiteStyles({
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
