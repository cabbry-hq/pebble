import { IconPlus, IconSearch, IconX } from "@tabler/icons-react";
import { getRouteApi } from "@tanstack/react-router";
import { useId, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { KeyCaps } from "@/lib/keys";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { PageHeader } from "../layout";

const WORD = /^[\p{L}'’-]+$/u;
/** Past this many words a filter earns its place. */
const FILTER_FROM = 12;

const route = getRouteApi("/words");

export function WordsPage() {
  const [words, setWords] = useStored(settings.personalWords);
  const [draft, setDraft] = useState("");
  // The filter lives in the URL (?q=) so a filtered list can be shared. The
  // input keeps its own copy: it must not wait on a navigation per keystroke.
  const search = route.useSearch();
  const navigate = route.useNavigate();
  const [query, setQueryText] = useState(search.q ?? "");
  const setQuery = (next: string) => {
    setQueryText(next);
    void navigate({ search: { q: next.trim() || undefined }, replace: true });
  };
  const [error, setError] = useState<string | null>(null);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const inputId = useId();

  const add = () => {
    const word = draft.trim();
    if (!word || !words) return;
    if (!WORD.test(word)) {
      setError("One word at a time, letters only.");
      return;
    }
    if (!words.some((w) => w.toLowerCase() === word.toLowerCase())) {
      setWords([...words, word].sort((a, b) => a.localeCompare(b)));
    }
    setJustAdded(word);
    setDraft("");
    setError(null);
  };

  // A dictionary index: words under their first letter.
  const groups = useMemo(() => {
    const q = query.trim().toLowerCase();
    const map = new Map<string, string[]>();
    const sorted = [...(words ?? [])].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
    for (const w of sorted) {
      if (q && !w.toLowerCase().includes(q)) continue;
      const letter = w[0].toLocaleUpperCase();
      map.set(letter, [...(map.get(letter) ?? []), w]);
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [words, query]);

  const count = words?.length ?? 0;

  return (
    <>
      <PageHeader title="Words">
        Your Personal Word List: names, places and terms that are never flagged, and are suggested like common words.
      </PageHeader>

      <form
        className={cn(
          "flex items-center gap-2 rounded-2xl bg-card p-2 pl-4 ring-1 ring-foreground/[0.08] transition-[box-shadow] duration-150",
          "focus-within:ring-2 focus-within:ring-ring dark:ring-foreground/[0.1]",
          error && "ring-destructive/60 focus-within:ring-destructive/60",
        )}
        onSubmit={(e) => {
          e.preventDefault();
          add();
        }}
      >
        <IconPlus aria-hidden className="size-[18px] shrink-0 text-muted-foreground" stroke={2} />
        <label htmlFor={inputId} className="sr-only">
          Word to add
        </label>
        <input
          id={inputId}
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          placeholder="Add a word, a name, a place"
          spellCheck={false}
          autoComplete="off"
          aria-invalid={!!error}
          aria-describedby={error ? `${inputId}-error` : undefined}
          className="h-10 min-w-0 flex-1 bg-transparent text-[16px] outline-none placeholder:text-muted-foreground"
        />
        {/* Empty, it waits in neutral rather than as a dimmed blue. The key that also adds rides inside. */}
        <Button
          type="submit"
          variant={draft.trim() ? "default" : "secondary"}
          disabled={!draft.trim()}
          className="gap-2 pr-1.5"
        >
          Add word
          <KeyCaps
            hotkey="Enter"
            capClassName={cn(
              "h-5 min-w-5 shadow-none",
              draft.trim() &&
                "border-white/25 border-b-white/40 bg-white/15 text-white dark:border-white/25 dark:border-b-white/40 dark:bg-white/15 dark:text-white",
            )}
          />
        </Button>
      </form>
      {error && (
        <p id={`${inputId}-error`} className="-mt-6 px-1 text-[13px] text-destructive">
          {error}
        </p>
      )}

      {count === 0 ? (
        <EmptyWords />
      ) : (
        <section className="flex flex-col gap-4" aria-label="Personal Word List">
          <div className="flex items-center justify-between gap-4 px-1">
            <h2 className="text-[15px] font-semibold tracking-[-0.01em]">
              {count} {count === 1 ? "word" : "words"}
            </h2>
            {(count >= FILTER_FROM || query) && (
              <label className="flex h-8 w-[220px] items-center gap-2 rounded-lg bg-muted px-2.5 text-[13px]">
                <IconSearch aria-hidden className="size-3.5 text-muted-foreground" />
                <span className="sr-only">Filter words</span>
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter"
                  className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
                />
              </label>
            )}
          </div>
          <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl bg-card ring-1 ring-foreground/[0.07] dark:ring-foreground/[0.09]">
            {groups.length === 0 ? (
              <p className="px-4 py-6 text-[14px] text-muted-foreground">No word matches “{query}”.</p>
            ) : (
              groups.map(([letter, list]) => (
                <div key={letter} className="flex gap-4 px-4 py-3">
                  <span
                    aria-hidden
                    className="w-5 shrink-0 pt-1 text-[13px] font-semibold text-muted-foreground tabular-nums"
                  >
                    {letter}
                  </span>
                  <ul className="flex flex-1 flex-wrap gap-1.5">
                    {list.map((w) => (
                      <li key={w}>
                        <span
                          className={cn(
                            "group flex h-8 items-center gap-0.5 rounded-lg bg-muted pr-1 pl-3 text-[14px] transition-[background-color,box-shadow] duration-300",
                            w === justAdded && "bg-primary/10 ring-1 ring-primary/30 dark:bg-primary/20",
                          )}
                        >
                          {w}
                          <button
                            type="button"
                            aria-label={`Remove ${w}`}
                            className="flex size-6 items-center justify-center rounded-md text-muted-foreground opacity-60 transition-[opacity,background-color] duration-150 outline-none group-hover:opacity-100 hover:bg-foreground/10 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
                            onClick={() => setWords((words ?? []).filter((x) => x !== w))}
                          >
                            <IconX className="size-3.5" />
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </div>
        </section>
      )}
    </>
  );
}

/** Teaches the other way in: learning a word right from the Island while typing. */
function EmptyWords() {
  return (
    <section className="flex flex-col items-center gap-5 rounded-2xl border border-dashed border-foreground/15 px-6 py-10 text-center dark:border-foreground/25">
      <div className="flex flex-col items-center gap-3" aria-hidden>
        <div className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <KeyCaps hotkey="Escape" />
          <KeyCaps hotkey="Escape" />
        </div>
        {/* A still of the Island's learn prompt. */}
        <div className="flex h-11 items-center gap-2.5 rounded-full bg-card pr-1.5 pl-4 text-[14px] shadow-[0_10px_30px_-8px_rgb(0_0_0/0.22),0_2px_6px_-2px_rgb(0_0_0/0.12)] ring-1 ring-foreground/10">
          <span>
            Learn <span className="font-semibold">Injamul</span>?
          </span>
          <span className="flex h-8 items-center rounded-full bg-primary px-3 text-[13px] font-medium text-primary-foreground">
            Learn
          </span>
        </div>
      </div>
      <div className="flex max-w-[42ch] flex-col gap-1">
        <h2 className="text-[15px] font-semibold">No words yet</h2>
        <p className="text-[14px] leading-[1.55] text-balance text-muted-foreground">
          While typing, press Esc twice on a word the Island keeps correcting and it offers to learn it. Or add one
          above.
        </p>
      </div>
    </section>
  );
}
