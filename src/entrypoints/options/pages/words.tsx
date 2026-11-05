import { IconX } from "@tabler/icons-react";
import { useId, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { Group, PageHeader } from "../layout";

const WORD = /^[\p{L}'’-]+$/u;

export function WordsPage() {
  const [words, setWords] = useStored(settings.personalWords);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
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
    setDraft("");
    setError(null);
  };

  return (
    <>
      <PageHeader title="Words">
        Your Personal Word List: names, places and terms that are never flagged and are suggested like common words.
      </PageHeader>

      <Group
        title={words?.length ? `${words.length} ${words.length === 1 ? "word" : "words"}` : "Your words"}
        description={
          <>
            Add words while typing, too: press <Kbd>Esc</Kbd> twice on a suggestion to learn the word.
          </>
        }
      >
        <div className="flex flex-col gap-3 p-4">
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <label htmlFor={inputId} className="sr-only">
              Word to add
            </label>
            <Input
              id={inputId}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value);
                setError(null);
              }}
              placeholder="Add a word, a name, a place…"
              spellCheck={false}
              aria-invalid={!!error}
              aria-describedby={error ? `${inputId}-error` : undefined}
            />
            <Button type="submit" variant="secondary" disabled={!draft.trim()}>
              Add word
            </Button>
          </form>
          {error && (
            <p id={`${inputId}-error`} className="-mt-1 text-[13px] text-destructive">
              {error}
            </p>
          )}
          {words && words.length > 0 ? (
            <ul className="flex flex-wrap gap-1.5" aria-label="Personal Word List">
              {words.map((w) => (
                <li key={w}>
                  <Badge variant="secondary" className="h-7 gap-1 rounded-lg pr-1 pl-2.5 text-[13px] font-normal">
                    {w}
                    <button
                      type="button"
                      aria-label={`Remove ${w}`}
                      className="flex size-5 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setWords(words.filter((x) => x !== w))}
                    >
                      <IconX className="size-3" />
                    </button>
                  </Badge>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-muted-foreground">
              Nothing here yet. Words you add show up here and stop being marked as misspelled.
            </p>
          )}
        </div>
      </Group>
    </>
  );
}
