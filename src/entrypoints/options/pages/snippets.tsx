import { IconArrowRight, IconPlus, IconTrash } from "@tabler/icons-react";
import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { ProBadge, useUpgrade } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { Textarea } from "@/components/ui/textarea";
import { FREE_LIMITS, usePro } from "@/lib/pro";
import { SNIPPET_MARK, suggestTrigger, TRIGGER } from "@/lib/snippets";
import * as settings from "@/lib/storage";
import { updateStored, useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { PageHeader, PANEL } from "../layout";

const route = getRouteApi("/snippets");
const SAVE_AFTER_MS = 300;
const newId = () => crypto.randomUUID().slice(0, 8);

export function SnippetsPage() {
  const { text: offered } = route.useSearch();
  const [snippets] = useStored(settings.snippets);
  const pro = usePro();
  const upgrade = useUpgrade();
  const all = snippets ?? [];
  const atLimit = pro === false && all.length >= FREE_LIMITS.snippets;
  const [fresh, setFresh] = useState<string | null>(null);

  const add = (text = "") => {
    if (atLimit) return upgrade("snippets");
    const snippet = {
      id: newId(),
      trigger: suggestTrigger(
        text || "snip",
        all.map((s) => s.trigger),
      ),
      text,
    };
    void updateStored(settings.snippets, (cur) => [...cur, snippet]);
    setFresh(snippet.id);
  };
  // A tip sent text over (?text=): save it once, then drop the param. At the
  // free limit, ask for Pro once and hold on to it; buying then saves it here.
  const took = useRef(false);
  const asked = useRef(false);
  useEffect(() => {
    if (took.current || !offered || snippets === undefined || pro === undefined) return;
    if (atLimit) {
      if (!asked.current) upgrade("snippets");
      asked.current = true;
      return;
    }
    took.current = true;
    if (!all.some((s) => s.text === offered)) add(offered);
    history.replaceState(null, "", "#/snippets");
  });

  const update = (id: string, patch: Partial<settings.Snippet>) =>
    void updateStored(settings.snippets, (cur) => cur.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  return (
    <>
      <PageHeader
        title="Snippets"
        action={
          <Button onClick={() => add()} className="rounded-md">
            <IconPlus data-icon="inline-start" stroke={2} />
            New snippet
            {atLimit && <ProBadge className="-mr-1 ml-0.5 bg-white/15 text-white ring-white/30 dark:text-white" />}
          </Button>
        }
      >
        Text you type often, a name away. Type <Kbd>{SNIPPET_MARK}</Kbd> and the name in any box, then pick it like a
        word.
      </PageHeader>

      {all.length === 0 ? (
        <EmptySnippets onAdd={add} />
      ) : (
        <section className="flex flex-col gap-2">
          {/* Column labels over the fields they name; rows carry their own aria-labels. */}
          <div aria-hidden className={cn(ROW_GRID, "hidden text-[12px] font-medium text-muted-foreground sm:grid")}>
            <span />
            <span className="px-0.5">Name</span>
            <span />
            <span className="px-0.5">What it types</span>
            <span />
          </div>
          <ol className="flex flex-col gap-2" aria-label="Your Snippets">
            {all.map((s, i) => (
              <SnippetRow
                key={s.id}
                index={i + 1}
                snippet={s}
                autoFocus={s.id === fresh}
                locked={pro === false && i >= FREE_LIMITS.snippets}
                taken={all.filter((o) => o.id !== s.id).map((o) => o.trigger)}
                onChange={(patch) => update(s.id, patch)}
                onDelete={() => void updateStored(settings.snippets, (cur) => cur.filter((o) => o.id !== s.id))}
              />
            ))}
          </ol>
        </section>
      )}
      {pro === false && (
        <p className="-mt-6 text-[12.5px] text-muted-foreground">
          {Math.min(all.length, FREE_LIMITS.snippets)} of {FREE_LIMITS.snippets} free Snippets used.{" "}
          <button
            type="button"
            onClick={() => upgrade("snippets")}
            className="rounded-sm font-medium text-primary underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring dark:text-[oklch(0.78_0.12_256)]"
          >
            Unlimited with Pro
          </button>
        </p>
      )}
    </>
  );
}

/** Number, name, arrow, text, delete: the labels share the rows' columns (SnippetRow). */
const ROW_GRID = "grid grid-cols-[20px_168px_16px_minmax(0,1fr)_32px] items-start gap-x-3";

const EXAMPLES = [
  { trigger: "addr", text: "221B Baker Street, London NW1 6XE" },
  { trigger: "thx", text: "Thanks so much, I really appreciate it." },
  { trigger: "cal", text: "Here's my calendar, grab any free slot: " },
];

function EmptySnippets({ onAdd }: { onAdd: (text?: string) => void }) {
  return (
    <div className={cn(PANEL, "items-center gap-4 divide-y-0 px-6 py-10 text-center")}>
      {/* The thing itself, in miniature: ;addr becoming the address. */}
      <div aria-hidden className="flex items-center gap-2 font-mono text-[13px]">
        <span className="rounded-md bg-foreground/[0.05] px-2 py-1">;addr</span>
        <IconArrowRight className="size-3.5 text-muted-foreground" stroke={2} />
        <span className="rounded-md bg-primary/[0.08] px-2 py-1 text-primary dark:text-[oklch(0.8_0.11_256)]">
          221B Baker Street…
        </span>
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-[14px] font-medium">No Snippets yet</p>
        <p className="max-w-[44ch] text-[13px] text-pretty text-muted-foreground">
          An address, a sign-off, a link you paste every day. Start with one of these or write your own.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-1.5">
        {EXAMPLES.map((e) => (
          <Button key={e.trigger} variant="outline" size="sm" className="rounded-md" onClick={() => onAdd(e.text)}>
            <IconPlus data-icon="inline-start" /> ;{e.trigger}
          </Button>
        ))}
      </div>
    </div>
  );
}

function SnippetRow({
  index,
  snippet,
  locked,
  taken,
  autoFocus,
  onChange,
  onDelete,
}: {
  index: number;
  snippet: settings.Snippet;
  locked: boolean;
  taken: string[];
  autoFocus: boolean;
  onChange: (patch: Partial<settings.Snippet>) => void;
  onDelete: () => void;
}) {
  const [draft, setDraft] = useState<settings.Snippet | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const value = draft ?? snippet;
  const name = value.trigger;
  const error = !TRIGGER.test(name)
    ? "Letters and numbers only"
    : taken.includes(name)
      ? "Another Snippet has this name"
      : null;

  const commit = (next: settings.Snippet) => {
    const bad = !TRIGGER.test(next.trigger) || taken.includes(next.trigger);
    // A bad name stays a draft on screen; the text still saves.
    onChange(bad ? { text: next.text } : { trigger: next.trigger, text: next.text });
    return bad;
  };
  const save = (next: settings.Snippet) => {
    setDraft(next);
    pending.current = next;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      pending.current = null;
      if (!commit(next)) setDraft(null);
    }, SAVE_AFTER_MS);
  };
  // Leaving the page mid-pause still saves.
  const pending = useRef<settings.Snippet | null>(null);
  const latest = useRef(commit);
  latest.current = commit;
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      if (pending.current) latest.current(pending.current);
    },
    [],
  );

  return (
    <li className="flex flex-col gap-2 sm:grid sm:grid-cols-[20px_168px_16px_minmax(0,1fr)_32px] sm:items-start sm:gap-x-3">
      <span
        aria-hidden
        className="hidden h-9 items-center justify-end text-[12.5px] text-muted-foreground tabular-nums sm:flex"
      >
        {index}
      </span>
      <div className="flex flex-col gap-1">
        <div className="relative">
          <span
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 font-mono text-[13px] text-muted-foreground"
          >
            {SNIPPET_MARK}
          </span>
          <Input
            aria-label="Name"
            value={name}
            maxLength={24}
            autoFocus={autoFocus}
            spellCheck={false}
            autoComplete="off"
            aria-invalid={!!error}
            onChange={(e) => save({ ...value, trigger: e.target.value.toLowerCase().replace(/\s/g, "") })}
            className="h-9 pl-[18px] font-mono text-[13px]"
          />
        </div>
        {error && <span className="text-[12px] text-destructive">{error}</span>}
        {locked && !error && (
          <span className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
            <ProBadge /> Paused on free
          </span>
        )}
      </div>
      {/* The name becomes the text: the arrow says so. */}
      <span aria-hidden className="hidden h-9 items-center justify-center text-muted-foreground sm:flex">
        <IconArrowRight className="size-4" stroke={1.75} />
      </span>
      <Textarea
        aria-label={`Text for ;${name}`}
        value={value.text}
        rows={2}
        placeholder="What it types"
        onChange={(e) => save({ ...value, text: e.target.value })}
        className="[field-sizing:content] min-h-9 flex-1 resize-none py-[7px] text-[13.5px] leading-5"
      />
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Delete ;${name}`}
        className="self-end text-muted-foreground hover:text-destructive sm:mt-1 sm:self-start"
        onClick={onDelete}
      >
        <IconTrash />
      </Button>
    </li>
  );
}
