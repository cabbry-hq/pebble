import {
  IconAlertCircle,
  IconCheck,
  IconDownload,
  IconLoader2,
  IconLock,
  IconSearch,
  IconX,
} from "@tabler/icons-react";
import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ExternalLink } from "@/components/external-link";
import { LockedNote, useUpgrade } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { request } from "@/lib/messages";
import { usePro } from "@/lib/pro";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { followsLanguage } from "@/lib/wording";
import { LANGUAGES, languageByCode, type Language } from "@/lib/words/languages";
import { Group, PageHeader, PANEL, Row } from "../layout";

const route = getRouteApi("/languages");

type Busy = Record<string, "installing" | "removing" | undefined>;

/** The same record without one language. */
function without<T>(record: Record<string, T>, code: string): Record<string, T> {
  const { [code]: _, ...rest } = record;
  return rest;
}

export function LanguagesPage() {
  const pro = usePro();
  const [codes] = useStored(settings.languages);
  const installed = useMemo(() => codes ?? [], [codes]);
  const [busy, setBusy] = useState<Busy>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  // Packs another device added through sync, not downloaded here yet.
  const [missing, setMissing] = useState<string[]>([]);
  const { lang } = route.useSearch();
  const [query, setQuery] = useState(() => (lang && languageByCode(lang)?.name) || "");
  const upgrade = useUpgrade();

  useEffect(() => {
    if (!pro || installed.length === 0) return setMissing([]);
    let live = true;
    void request("lang:missing", null).then(
      (m) => live && setMissing(m),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [pro, installed]);

  const run = async (code: string, kind: "lang:install" | "lang:remove") => {
    setBusy((b) => ({ ...b, [code]: kind === "lang:install" ? "installing" : "removing" }));
    setErrors((x) => without(x, code));
    try {
      await request(kind, { code });
      setMissing((m) => m.filter((c) => c !== code));
    } catch (e) {
      setErrors((x) => ({ ...x, [code]: e instanceof Error ? e.message : "Something went wrong." }));
    }
    setBusy((b) => without(b, code));
  };

  const available = useMemo(() => {
    const q = query.trim().toLowerCase();
    return LANGUAGES.filter((l) => !installed.includes(l.code)).filter(
      (l) => !q || l.name.toLowerCase().includes(q) || l.native.toLowerCase().includes(q),
    );
  }, [installed, query]);

  return (
    <>
      <PageHeader title="Languages">
        Spelling help in more languages, next to English. {followsLanguage()} and never flags a word that's right in any
        of yours.
      </PageHeader>

      <Group title="Your languages">
        <Row label="English" hint="Built in">
          <span className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground">
            <IconCheck className="size-4 text-primary" stroke={2} /> Always on
          </span>
        </Row>
        {installed.map((code) => {
          const lang = languageByCode(code);
          if (!lang) return null;
          const state = busy[code];
          const isMissing = missing.includes(code);
          return (
            <Row
              key={code}
              label={lang.name}
              hint={
                errors[code] ? (
                  <span className="text-destructive">{errors[code]}</span>
                ) : isMissing ? (
                  "Added on another device. Download it here too."
                ) : (
                  lang.native
                )
              }
            >
              <span className="flex items-center gap-1">
                {isMissing && pro && (
                  <Button size="sm" variant="outline" disabled={!!state} onClick={() => void run(code, "lang:install")}>
                    {state === "installing" ? <Spinner /> : <IconDownload data-icon="inline-start" />}
                    Download
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!!state}
                  aria-label={`Remove ${lang.name}`}
                  className="text-muted-foreground hover:text-destructive"
                  onClick={() => void run(code, "lang:remove")}
                >
                  {state === "removing" ? <Spinner /> : <IconX data-icon="inline-start" />}
                  Remove
                </Button>
              </span>
            </Row>
          );
        })}
      </Group>

      <section className="flex flex-col gap-3" aria-labelledby="add-language">
        <div className="flex items-end justify-between gap-4">
          <div className="flex flex-col gap-0.5">
            <h2 id="add-language" className="text-[14px] font-semibold tracking-[-0.01em]">
              Add a language
            </h2>
            <p className="text-[13px] text-muted-foreground">A one-time download of about 1 MB. Works offline after.</p>
          </div>
          <div className="relative w-[200px] shrink-0">
            <IconSearch
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              stroke={1.75}
            />
            <Input
              aria-label="Find a language"
              placeholder="Find a language"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="pl-8"
            />
          </div>
        </div>
        <ul className={PANEL} aria-label="Languages you can add">
          {pro === false && (
            <li>
              <LockedNote feature="languages">18 more languages with Pebble Pro.</LockedNote>
            </li>
          )}
          {available.length === 0 && (
            <li className="px-4 py-6 text-center text-[13px] text-muted-foreground">
              {query ? `No language matches “${query}”.` : "Every language is added."}
            </li>
          )}
          {available.map((lang) => (
            <AvailableRow
              key={lang.code}
              lang={lang}
              pro={pro}
              state={busy[lang.code]}
              error={errors[lang.code]}
              onAdd={() => (pro === false ? upgrade("languages") : void run(lang.code, "lang:install"))}
            />
          ))}
        </ul>
        <p className="text-[12px] leading-[1.5] text-muted-foreground">
          Word lists from{" "}
          <ExternalLink
            href="https://github.com/hermitdave/FrequencyWords"
            className="rounded-sm underline underline-offset-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            FrequencyWords
          </ExternalLink>{" "}
          by Hermit Dave, CC BY-SA 4.0.
        </p>
      </section>
    </>
  );
}

function AvailableRow({
  lang,
  pro,
  state,
  error,
  onAdd,
}: {
  lang: Language;
  pro: boolean | undefined;
  state: Busy[string];
  error?: string;
  onAdd: () => void;
}) {
  return (
    <li className="flex min-h-11 items-center justify-between gap-4 py-1.5 pr-2 pl-4">
      <span className="flex min-w-0 flex-col">
        <span className="flex items-baseline gap-2 text-[13.5px]">
          <span className="font-medium">{lang.name}</span>
          {lang.native !== lang.name && <span className="text-[12.5px] text-muted-foreground">{lang.native}</span>}
        </span>
        {error && (
          <span className="flex items-center gap-1 text-[12.5px] text-destructive">
            <IconAlertCircle className="size-3.5" /> {error}
          </span>
        )}
      </span>
      <Button
        size="sm"
        variant="ghost"
        disabled={!!state}
        aria-label={pro === false ? `Add ${lang.name}, with Pebble Pro` : `Add ${lang.name}`}
        onClick={onAdd}
      >
        {state === "installing" ? (
          <Spinner />
        ) : pro === false ? (
          <IconLock data-icon="inline-start" className="text-muted-foreground" />
        ) : (
          <IconDownload data-icon="inline-start" />
        )}
        {state === "installing" ? "Adding…" : "Add"}
      </Button>
    </li>
  );
}

const Spinner = () => <IconLoader2 data-icon="inline-start" className="animate-spin" aria-hidden />;
