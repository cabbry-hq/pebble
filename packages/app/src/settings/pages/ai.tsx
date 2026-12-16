import {
  IconAlertCircle,
  IconChevronRight,
  IconCircleCheckFilled,
  IconCopy,
  IconCursorText,
  IconExternalLink,
  IconPalette,
  IconReplace,
  type Icon,
} from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import { useId, useState } from "react";
import { EffortSelect } from "@/components/effort-select";
import { ExternalLink } from "@/components/external-link";
import { ModelPicker } from "@/components/model-picker";
import { Tabs, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useModels } from "@/components/use-models";
import { EFFORT_LABELS, effortFor } from "@/lib/ai/effort";
import { useAiStatus } from "@/lib/ai/use-ai-status";
import { host } from "@/lib/host";
import { request } from "@/lib/messages";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { aPlace, copyLeaves, placeName, signInWaiting, thisPlace } from "@/lib/wording";
import { Group, PageHeader, PANEL, Row, Stage } from "../layout";
import { ModeStill, RowButtonsStill } from "../stills";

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
      <StyleLink />
      <DisplayGroup />
      {/* The desktop Island takes no clicks over Rewrites, so the row's buttons this is for never show there. */}
      {host().kind !== "desktop" && <CloseAfterGroup />}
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
    }
    setSigningIn(false);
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
            signInWaiting()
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
              onValueChange={(v) => v && setEffort(v)}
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
  const [effort, setEffort] = useStored(settings.openrouterEffort);
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const { models } = useModels("openrouter");
  const current = models?.find((m) => m.id === model);
  const efforts = current?.efforts ?? [];
  return (
    <>
      <Row
        stacked
        htmlFor={id}
        label="API key"
        hint={
          <>
            Stays on {thisPlace()}.{" "}
            <ExternalLink
              className="inline-flex items-center gap-0.5 text-primary underline-offset-2 hover:underline"
              href="https://openrouter.ai/settings/keys"
            >
              Create a key <IconExternalLink className="size-3" />
            </ExternalLink>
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
        <ModelPicker
          provider="openrouter"
          value={model ?? null}
          onChange={(next, option) => {
            setModel(next);
            if (effort !== undefined) setEffort(effortFor(option, effort));
          }}
        />
      </Row>
      {current && efforts.length > 0 && effort !== undefined && (
        <Row
          label="Reasoning"
          hint={`Higher thinks longer before it answers.${current.defaultEffort ? ` ${EFFORT_LABELS[current.defaultEffort] ?? current.defaultEffort} is this model's default.` : ""}`}
        >
          <EffortSelect efforts={efforts} value={effortFor(current, effort)} onChange={setEffort} />
        </Row>
      )}
    </>
  );
}

// ---- Showing Rewrites ------------------------------------------------------------

const WRITING_MODES: { value: settings.WritingMode; label: string; hint: string; icon: Icon }[] = [
  { value: "replace", label: "Replace", hint: "The rewrite takes the place of your text.", icon: IconReplace },
  {
    value: "insert",
    label: "Insert",
    hint: "The rewrite goes in at the caret; your text stays.",
    icon: IconCursorText,
  },
  {
    value: "copy",
    label: "Copy",
    get hint() {
      return `The rewrite is copied to the clipboard; ${copyLeaves()} is left alone.`;
    },
    icon: IconCopy,
  },
];

/** A row label with the writing mode's icon before it. */
function ModeLabel({ icon: ModeIcon, children }: { icon: Icon; children: string }) {
  return (
    <span className="flex items-center gap-2.5">
      <ModeIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" stroke={1.75} />
      {children}
    </span>
  );
}

function DisplayGroup() {
  const [highlight, setHighlight] = useStored(settings.highlightChanges);
  const [mode, setMode] = useStored(settings.writingMode);
  const id = useId();
  const current = WRITING_MODES.find((m) => m.value === (mode ?? "replace"))!;
  return (
    <Group title="Using rewrites" description="What happens when you pick a rewrite in the Island.">
      <Stage>
        <ModeStill mode={current.value} />
      </Stage>
      <Row label="Writing mode" hint={current.hint}>
        <Tabs variant="segment" value={current.value} onValueChange={(v) => setMode(v as settings.WritingMode)}>
          <TabsList aria-label="Writing mode" className="bg-muted">
            {WRITING_MODES.map((m) => (
              <TabsTrigger
                key={m.value}
                value={m.value}
                icon={<m.icon className="size-3.5" stroke={1.75} />}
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

const CLOSE_AFTER: { mode: settings.WritingMode; label: string; icon: Icon }[] = [
  { mode: "replace", label: "Replacing your text", icon: IconReplace },
  { mode: "insert", label: "Inserting at the caret", icon: IconCursorText },
  { mode: "copy", label: "Copying", icon: IconCopy },
];

function CloseAfterGroup() {
  const [closeAfter, setCloseAfter] = useStored(settings.closeRewritesAfter);
  const id = useId();
  const on = closeAfter ?? [];
  return (
    <Group
      title="Close the rewrites after"
      description="For the Replace, Insert and Copy buttons on each rewrite. Enter, a number or a click on the rewrite always closes them, and so do Esc and a click outside."
    >
      <Stage>
        <RowButtonsStill />
      </Stage>
      {CLOSE_AFTER.map(({ mode, label, icon }) => (
        <Row key={mode} htmlFor={`${id}-${mode}`} label={<ModeLabel icon={icon}>{label}</ModeLabel>}>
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

// ---- Style ---------------------------------------------------------------------

/** The Style rewrites follow, as a way to the Styles page where it's chosen and edited. */
function StyleLink() {
  const [styles] = useStored(settings.styles);
  const [defaultId] = useStored(settings.defaultStyleId);
  const [siteMap] = useStored(settings.siteStyles);
  if (!styles) return null;
  const current = styles.find((s) => s.id === (defaultId ?? settings.DEFAULT_STYLE_ID)) ?? styles[0];
  const sites = Object.keys(siteMap ?? {}).length;
  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Style</h2>
      <Link
        to="/styles"
        className={cn(
          PANEL,
          "group/style flex-row items-center gap-3.5 divide-y-0 px-4 py-3.5 transition-[background-color] duration-150 outline-none",
          "hover:bg-foreground/[0.02] focus-visible:ring-2 focus-visible:ring-ring",
        )}
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-primary/[0.09] text-primary dark:bg-primary/[0.18] dark:text-[oklch(0.8_0.11_256)]">
          <IconPalette className="size-[18px]" stroke={1.75} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[13.5px] font-medium">
            Rewrites follow{" "}
            <span className="text-primary dark:text-[oklch(0.8_0.11_256)]">{current?.name || "Untitled"}</span>
          </span>
          <span className="text-[12.5px] leading-[18px] text-pretty text-muted-foreground">
            {sites > 0
              ? `${sites === 1 ? `One ${placeName()} has a Style of its own` : `${sites} ${placeName()}s have their own Style`}. Choose and edit Styles.`
              : `Choose another Style, edit its directions, or give ${aPlace()} its own.`}
          </span>
        </span>
        <IconChevronRight
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform duration-150 group-hover/style:translate-x-0.5 group-hover/style:text-foreground"
          stroke={2}
        />
      </Link>
    </section>
  );
}
