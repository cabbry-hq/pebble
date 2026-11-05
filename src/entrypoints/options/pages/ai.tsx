import { IconAlertCircle, IconArrowBackUp, IconCircleCheckFilled, IconExternalLink } from "@tabler/icons-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { Button } from "@/components/ui/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { request, type AiStatus, type ModelOption } from "@/lib/messages";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { Group, PageHeader, Row } from "../layout";

export function AiPage({ onNavigate }: { onNavigate: (page: "general") => void }) {
  const [enabled] = useStored(settings.rewritesEnabled);
  return (
    <>
      <PageHeader title="AI rewrites">
        The model that writes rewrites, and the standing directions it follows.
      </PageHeader>
      {enabled === false && (
        <div className="flex items-center justify-between gap-4 rounded-xl bg-muted px-4 py-3 text-[14px]">
          <span>AI rewrites are turned off, so these settings aren't used right now.</span>
          <Button size="sm" variant="outline" onClick={() => onNavigate("general")}>
            Turn on in General
          </Button>
        </div>
      )}
      <ModelGroup />
      <DisplayGroup />
      <PromptGroup />
    </>
  );
}

// ---- Model ---------------------------------------------------------------------

function ModelGroup() {
  const [provider, setProvider] = useStored(settings.provider);
  const [credentials] = useStored(settings.chatgptCredentials);
  const [key] = useStored(settings.openrouterKey);
  const [orModel] = useStored(settings.openrouterModel);
  const [gptModel] = useStored(settings.chatgptModel);
  const [status, setStatus] = useState<AiStatus | null>(null);
  useEffect(() => {
    void request("ai:status", null).then(setStatus).catch(() => setStatus(null));
  }, [provider, credentials, key, orModel, gptModel]);

  if (!provider) return null;
  return (
    <Group
      title="Model"
      description={
        status ? (
          status.ready ? (
            <span className="inline-flex items-center gap-1.5 text-foreground/80">
              <IconCircleCheckFilled aria-hidden className="size-4 text-primary" />
              Connected to <span className="font-medium text-foreground">{status.model}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-foreground/80">
              <IconAlertCircle aria-hidden className="size-4 text-amber-600 dark:text-amber-400" stroke={2} />
              {status.reason} to start.
            </span>
          )
        ) : (
          "Rewrites come from one model at a time."
        )
      }
    >
      <Row label="Provider">
        <Tabs variant="segment" value={provider} onValueChange={(v) => setProvider(v as settings.Provider)}>
          <TabsList aria-label="Provider" className="bg-muted">
            <TabsTrigger
              value="chatgpt"
              className="px-3 text-[13px] [&>[data-tabs-label]]:text-foreground"
              indicatorClassName="bg-background shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:bg-secondary"
            >
              ChatGPT
            </TabsTrigger>
            <TabsTrigger
              value="openrouter"
              className="px-3 text-[13px] [&>[data-tabs-label]]:text-foreground"
              indicatorClassName="bg-background shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:bg-secondary"
            >
              OpenRouter
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </Row>
      {provider === "chatgpt" ? <ChatgptRows /> : <OpenRouterRows />}
    </Group>
  );
}

function ChatgptRows() {
  const [credentials] = useStored(settings.chatgptCredentials);
  const [model, setModel] = useStored(settings.chatgptModel);
  const [effort, setEffort] = useStored(settings.chatgptEffort);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = async () => {
    setSigningIn(true);
    setError(null);
    try {
      await request("auth:chatgpt:signIn", null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <>
      <Row
        label={credentials ? "Signed in to ChatGPT" : "ChatGPT account"}
        hint={
          error ? (
            <span className="text-destructive">{error}</span>
          ) : credentials ? (
            (credentials.email ?? "Your ChatGPT plan pays for rewrites.")
          ) : signingIn ? (
            "Finish signing in on the tab that opened. It closes by itself."
          ) : (
            "Uses your ChatGPT plan through the Codex sign-in. Unofficial: OpenAI can change or block it."
          )
        }
      >
        {credentials ? (
          <Button variant="outline" size="sm" onClick={() => void request("auth:chatgpt:signOut", null)}>
            Sign out
          </Button>
        ) : (
          <Button size="sm" disabled={signingIn} onClick={() => void signIn()}>
            {signingIn ? "Waiting for sign-in…" : "Sign in with ChatGPT"}
          </Button>
        )}
      </Row>
      {credentials && (
        <>
          <Row label="Model" hint="Smaller models answer faster.">
            <ModelPicker provider="chatgpt" value={model ?? null} onChange={setModel} />
          </Row>
          <Row label="Reasoning" hint="Medium balances quality and speed.">
            <Select
              value={effort ?? "medium"}
              onValueChange={(v) => v && setEffort(v as settings.ReasoningEffort)}
              items={{ low: "Low", medium: "Medium", high: "High" }}
            >
              <SelectTrigger className="w-[150px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
              </SelectContent>
            </Select>
          </Row>
        </>
      )}
    </>
  );
}

function OpenRouterRows() {
  const [key, setKey] = useStored(settings.openrouterKey);
  const [model, setModel] = useStored(settings.openrouterModel);
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  return (
    <>
      <Row
        stacked
        htmlFor={id}
        label="API key"
        hint={
          <>
            Stays in this browser.{" "}
            <a
              className="inline-flex items-center gap-0.5 text-primary underline-offset-2 hover:underline"
              href="https://openrouter.ai/settings/keys"
              target="_blank"
              rel="noreferrer"
            >
              Create a key <IconExternalLink className="size-3" />
            </a>
          </>
        }
      >
        <Input
          id={id}
          type="password"
          autoComplete="off"
          spellCheck={false}
          placeholder="sk-or-…"
          value={draft ?? key ?? ""}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft === null) return;
            setKey(draft.trim() || null);
            setDraft(null);
          }}
        />
      </Row>
      <Row label="Model" hint="Only models that can return structured output are listed.">
        <ModelPicker provider="openrouter" value={model ?? null} onChange={setModel} />
      </Row>
    </>
  );
}

function ModelPicker({
  provider,
  value,
  onChange,
}: {
  provider: settings.Provider;
  value: string | null;
  onChange: (id: string) => void;
}) {
  const [models, setModels] = useState<ModelOption[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setError(null);
    request("models:list", { provider })
      .then((m) => live && setModels(m))
      .catch((e: unknown) => live && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      live = false;
    };
  }, [provider, attempt]);

  const selected = useMemo(
    () => models?.find((m) => m.id === value) ?? (value ? { id: value, name: value } : null),
    [models, value],
  );

  if (error) {
    return (
      <Button variant="outline" size="sm" onClick={() => setAttempt((a) => a + 1)} title={error}>
        Couldn't load models. Retry
      </Button>
    );
  }
  return (
    <Combobox
      items={models ?? []}
      value={selected}
      onValueChange={(m: ModelOption | null) => m && onChange(m.id)}
      itemToStringLabel={(m: ModelOption) => m.name}
      isItemEqualToValue={(a: ModelOption, b: ModelOption) => a.id === b.id}
    >
      <ComboboxInput
        className="w-[240px]"
        aria-label="Model"
        placeholder={models ? "Search models" : "Loading models…"}
        disabled={!models}
      />
      <ComboboxContent>
        <ComboboxEmpty>No model matches.</ComboboxEmpty>
        <ComboboxList>
          {(m: ModelOption) => (
            <ComboboxItem key={m.id} value={m}>
              <span className="truncate">{m.name}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  );
}

// ---- Showing Rewrites ------------------------------------------------------------

const WRITING_MODES: { value: settings.WritingMode; label: string; hint: string }[] = [
  { value: "replace", label: "Replace", hint: "The rewrite takes the place of your text." },
  { value: "insert", label: "Insert", hint: "The rewrite goes in at the caret; your text stays." },
  { value: "copy", label: "Copy", hint: "The rewrite is copied to the clipboard; the page is left alone." },
];

function DisplayGroup() {
  const [highlight, setHighlight] = useStored(settings.highlightChanges);
  const [mode, setMode] = useStored(settings.writingMode);
  const id = useId();
  const current = WRITING_MODES.find((m) => m.value === (mode ?? "replace"))!;
  return (
    <Group title="Using rewrites">
      <Row label="Writing mode" hint={current.hint}>
        <Tabs variant="segment" value={current.value} onValueChange={(v) => setMode(v as settings.WritingMode)}>
          <TabsList aria-label="Writing mode" className="bg-muted">
            {WRITING_MODES.map((m) => (
              <TabsTrigger
                key={m.value}
                value={m.value}
                className="px-3 text-[13px] [&>[data-tabs-label]]:text-foreground"
                indicatorClassName="bg-background shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:bg-secondary"
              >
                {m.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </Row>
      <Row htmlFor={id} label="Highlight what changed" hint="Marks the words each rewrite changed from your text.">
        <Switch id={id} checked={highlight ?? true} onCheckedChange={setHighlight} />
      </Row>
    </Group>
  );
}

// ---- System Prompt -------------------------------------------------------------

function PromptGroup() {
  const [prompt, setPrompt] = useStored(settings.systemPrompt);
  const [draft, setDraft] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const value = draft ?? prompt ?? "";
  const isDefault = value === settings.DEFAULT_SYSTEM_PROMPT;
  const save = (next: string) => {
    setDraft(next);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setPrompt(next);
      setDraft(null);
    }, 400);
  };
  return (
    <Group
      title="System Prompt"
      description="Standing directions for every rewrite. An instruction you type in the Island is added on top of these."
    >
      <div className="flex flex-col">
        <Textarea
          aria-label="System Prompt"
          value={value}
          onChange={(e) => save(e.target.value)}
          className={cn(
            "min-h-[220px] resize-y rounded-none border-0 bg-transparent px-4 py-3.5 text-[14px] leading-6 shadow-none",
            "focus-visible:ring-0 dark:bg-transparent",
          )}
        />
        <div className="flex items-center justify-between gap-3 border-t border-border px-4 py-2 text-[12px] text-muted-foreground">
          <span>{draft !== null ? "Saving…" : "Saved"}</span>
          <Button
            variant="ghost"
            size="sm"
            disabled={isDefault}
            onClick={() => {
              window.clearTimeout(timer.current);
              setDraft(null);
              setPrompt(settings.DEFAULT_SYSTEM_PROMPT);
            }}
          >
            <IconArrowBackUp data-icon="inline-start" /> Reset to default
          </Button>
        </div>
      </div>
    </Group>
  );
}
