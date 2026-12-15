import { IconAlertCircle, IconCircleCheckFilled, IconExternalLink } from "@tabler/icons-react";
import { useId, useState, type ReactNode } from "react";
import { ExternalLink } from "@/components/external-link";
import { ModelPicker } from "@/components/model-picker";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { effortFor } from "@/lib/ai/effort";
import { request } from "@/lib/messages";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { signInWaiting, thisPlace } from "@/lib/wording";
import { Choices, Heading } from "./choices";

type AiChoice = settings.Provider | "off";

export function AiStep({ onCommit }: { onCommit: () => void }) {
  const [enabled, setEnabled] = useStored(settings.rewritesEnabled);
  const [provider, setProvider] = useStored(settings.provider);
  if (enabled === undefined || provider === undefined)
    return (
      <Heading id="ai-title" title="Where should rewrites come from?">
        {AI_LEAD}
      </Heading>
    );
  const value: AiChoice = !enabled ? "off" : (provider ?? "chatgpt");
  return (
    <>
      <Heading id="ai-title" title="Where should rewrites come from?">
        {AI_LEAD}
      </Heading>
      <Choices<AiChoice>
        labelledBy="ai-title"
        value={value}
        onCommit={onCommit}
        onChange={(v) => {
          if (v === "off") return setEnabled(false);
          setEnabled(true);
          setProvider(v);
        }}
        options={[
          { value: "chatgpt", label: "ChatGPT", hint: "Uses your ChatGPT plan" },
          { value: "openrouter", label: "OpenRouter", hint: "Your own key, any model" },
          { value: "off", label: "Not now", hint: "Spelling only, works offline" },
        ]}
      />
      {value === "chatgpt" && <ChatgptPanel />}
      {value === "openrouter" && <OpenRouterPanel />}
    </>
  );
}

const AI_LEAD =
  "Hold a key in any text box and Pebble offers three rewrites of what you wrote. Spelling help works either way.";

/** The chosen answer's details, on the card itself under a hairline. */
function Panel({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-col gap-3 border-t border-border pt-5 text-[13.5px] leading-5">{children}</div>;
}

function ChatgptPanel() {
  const [credentials] = useStored(settings.chatgptCredentials);
  const [signingIn, setSigningIn] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (credentials === undefined) return null;

  if (credentials) {
    return (
      <Panel>
        <span className="flex items-center gap-2 font-medium">
          <IconCircleCheckFilled aria-hidden className="size-[18px] shrink-0 text-primary" />
          Signed in{credentials.email ? ` as ${credentials.email}` : ""}
        </span>
      </Panel>
    );
  }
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
    <Panel>
      <div className="flex items-center justify-between gap-3">
        <span className="max-w-[34ch] min-w-0 flex-1 text-muted-foreground">
          {signingIn ? signInWaiting() : "Sign in with your ChatGPT account."}
        </span>
        <Button data-finish-setup className="shrink-0" disabled={signingIn} onClick={() => void signIn()}>
          {signingIn ? "Waiting for sign-in…" : "Sign in with ChatGPT"}
        </Button>
      </div>
      {error && (
        <span role="alert" className="flex items-start gap-1.5 text-destructive">
          <IconAlertCircle aria-hidden className="mt-px size-4 shrink-0" stroke={2} />
          {error}
        </span>
      )}
    </Panel>
  );
}

function OpenRouterPanel() {
  const [key, setKey] = useStored(settings.openrouterKey);
  const [model, setModel] = useStored(settings.openrouterModel);
  const [effort, setEffort] = useStored(settings.openrouterEffort);
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  if (key === undefined) return null;
  return (
    <Panel>
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={id} className="font-medium">
            API key
          </label>
          <ExternalLink
            className="inline-flex items-center gap-0.5 text-[13px] text-primary underline-offset-2 hover:underline"
            href="https://openrouter.ai/settings/keys"
          >
            Create a key <IconExternalLink className="size-3" />
          </ExternalLink>
        </div>
        <Input
          id={id}
          data-finish-setup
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
        <span className="text-[12.5px] text-muted-foreground">Stays on {thisPlace()}.</span>
      </div>
      {key && (
        <div className="flex flex-col gap-1.5">
          <span className="font-medium">Model</span>
          <ModelPicker
            provider="openrouter"
            value={model ?? null}
            onChange={(next, option) => {
              setModel(next);
              if (effort !== undefined) setEffort(effortFor(option, effort));
            }}
            className="w-full"
          />
        </div>
      )}
    </Panel>
  );
}
