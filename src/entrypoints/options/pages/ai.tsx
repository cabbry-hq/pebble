import { IconAlertCircle, IconCircleCheckFilled, IconExternalLink } from "@tabler/icons-react";
import { useEffect, useId, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Tabs, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { ModelPicker } from "@/components/model-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useAiStatus } from "@/lib/ai/use-ai-status";
import { request } from "@/lib/messages";
import { FREE_LIMITS, usePro } from "@/lib/pro";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { Group, PageHeader, Row } from "../layout";

export function AiPage() {
  const [enabled] = useStored(settings.rewritesEnabled);
  return (
    <>
      <PageHeader title="AI rewrites">
        The model that writes rewrites, and the standing directions it follows.
      </PageHeader>
      {enabled === false && (
        <div className="flex items-center justify-between gap-4 rounded-xl bg-muted px-4 py-3 text-[14px]">
          <span>AI rewrites are turned off, so these settings aren't used right now.</span>
          <Button
            size="sm"
            variant="outline"
            nativeButton={false}
            render={<Link to="/general" search={{ focus: "rewrites" }} />}
          >
            Turn on in General
          </Button>
        </div>
      )}
      <ModelGroup />
      <StyleGroup />
      <DisplayGroup />
      <CloseAfterGroup />
    </>
  );
}

// ---- Model ---------------------------------------------------------------------

function ModelGroup() {
  const [provider, setProvider] = useStored(settings.provider);
  const status = useAiStatus();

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
              Not connected yet.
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
              indicatorClassName="bg-background shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:bg-white/[0.13] dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07),0_1px_2px_rgb(0_0_0/0.4)]"
            >
              ChatGPT
            </TabsTrigger>
            <TabsTrigger
              value="openrouter"
              className="px-3 text-[13px] [&>[data-tabs-label]]:text-foreground"
              indicatorClassName="bg-background shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:bg-white/[0.13] dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07),0_1px_2px_rgb(0_0_0/0.4)]"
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
                indicatorClassName="bg-background shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:bg-white/[0.13] dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07),0_1px_2px_rgb(0_0_0/0.4)]"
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

const CLOSE_AFTER: { mode: settings.WritingMode; label: string }[] = [
  { mode: "replace", label: "Replacing your text" },
  { mode: "insert", label: "Inserting at the caret" },
  { mode: "copy", label: "Copying" },
];

function CloseAfterGroup() {
  const [closeAfter, setCloseAfter] = useStored(settings.closeRewritesAfter);
  const id = useId();
  const on = closeAfter ?? [];
  return (
    <Group
      title="Close the rewrites after"
      description="Left off, the rewrites stay open after you use one, so you can try another in its place. Esc or a click outside closes them."
    >
      {CLOSE_AFTER.map(({ mode, label }) => (
        <Row key={mode} htmlFor={`${id}-${mode}`} label={label}>
          <Switch
            id={`${id}-${mode}`}
            checked={on.includes(mode)}
            onCheckedChange={(checked) =>
              setCloseAfter(checked ? [...on.filter((m) => m !== mode), mode] : on.filter((m) => m !== mode))
            }
          />
        </Row>
      ))}
    </Group>
  );
}

// ---- System Prompt -------------------------------------------------------------


/** The Style rewrites use unless the Composer or a site picks another. */
function StyleGroup() {
  const [styles] = useStored(settings.styles);
  const [defaultId, setDefaultId] = useStored(settings.defaultStyleId);
  const pro = usePro();
  // Free: only the active Styles can be the default; rewrites don't use paused ones.
  const all = pro === false ? (styles ?? []).slice(0, FREE_LIMITS.styles) : (styles ?? []);
  const value = all.some((s) => s.id === defaultId) ? defaultId! : (all[0]?.id ?? "");
  const items = Object.fromEntries(all.map((s) => [s.id, s.name || "Untitled"]));
  return (
    <Group
      title="Style"
      description="Standing directions for every rewrite. An instruction you type in the Composer is added on top."
      action={
        <Link
          to="/styles"
          className="shrink-0 self-start rounded-sm text-[13px] leading-5 font-medium text-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring dark:text-[oklch(0.78_0.12_256)]"
        >
          Edit Styles
        </Link>
      }
    >
      <Row label="Default Style" hint={all.find((s) => s.id === value)?.prompt.trim() || "No directions yet"}>
        <Select value={value} onValueChange={(v) => v && setDefaultId(v)} items={items}>
          <SelectTrigger className="w-[180px]" aria-label="Default Style">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {all.map((s) => (
              <SelectItem key={s.id} value={s.id}>
                {s.name || "Untitled"}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
    </Group>
  );
}
