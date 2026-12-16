import { IconPlayerPause, IconPlus, IconStarFilled } from "@tabler/icons-react";
import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ProBadge, useUpgrade } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { host } from "@/lib/host";
import { KeyCaps } from "@/lib/keys";
import { FREE_LIMITS, usePro } from "@/lib/pro";
import { KIND_VOICE } from "@/lib/site-kinds";
import * as settings from "@/lib/storage";
import { updateStored, useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { aPlace } from "@/lib/wording";
import { AppStyles } from "./app-styles";
import { HOST, SiteStyles } from "./site-styles";
import { StyleEditor } from "./style-editor";

const route = getRouteApi("/ai");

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

/** The bottom of AI rewrites: the Styles rewrites follow, and the apps or sites with their own. */
export function StylesSection() {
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
    history.replaceState(null, "", "#/ai");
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
    history.replaceState(null, "", `#/ai?site=${encodeURIComponent(site)}`);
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
  // Sent here for Styles (a tip, the popup, the Island): start at them, below the model.
  const sent = !!(site || offered);
  useEffect(() => {
    if (sent) document.getElementById("styles")?.scrollIntoView({ block: "start" });
  }, [sent]);
  const unusedStarters = STARTERS.filter((t) => !all.some((s) => s.name === t.name));

  return (
    <>
      <div id="styles" className="flex scroll-mt-8 items-end justify-between gap-4">
        <div className="flex flex-col gap-0.5">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Styles</h2>
          <p className="text-[13px] leading-5 text-pretty text-muted-foreground">
            Standing directions for rewrites. Switch Styles with <KeyCaps hotkey="Tab" className="align-middle" /> in
            the Composer, or give {aPlace()} its own.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => add()}>
          <IconPlus data-icon="inline-start" stroke={2} />
          New style
          {atLimit && <ProBadge className="-mr-1 ml-0.5" />}
        </Button>
      </div>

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

      {host().kind === "desktop" ? (
        <AppStyles styles={all} focusApp={site} />
      ) : (
        <SiteStyles styles={all} focusSite={site} prefill={kind ? undefined : site} />
      )}
    </>
  );
}
