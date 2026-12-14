import { IconPin, IconPuzzle } from "@tabler/icons-react";
import { host } from "@/lib/host";
import { CHARGE_KEY_LABELS, isMac } from "@/lib/keys";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { copyLeaves, trayHint } from "@/lib/wording";
import { Choices, Heading, type Option } from "./choices";
import { Practice } from "./Practice";

const KEY_HINTS: Record<settings.ChargeKey, string> = isMac
  ? { Alt: "Either Option key", AltRight: "Left Option stays free", Control: "Either Control key" }
  : { Alt: "Either Alt key", AltRight: "Left Alt stays free for menus", Control: "Either Ctrl key" };

export function KeyStep({ onCommit }: { onCommit: () => void }) {
  const [key, setKey] = useStored(settings.chargeKey);
  return (
    <>
      <Heading id="key-title" title="Which key do you hold to rewrite?">
        Hold it in any text box and Pebble rewrites what you wrote. A quick tap opens a box to say what to change.
      </Heading>
      {key && (
        <Choices<settings.ChargeKey>
          labelledBy="key-title"
          value={key}
          onChange={setKey}
          onCommit={onCommit}
          options={(["Alt", "AltRight", "Control"] as const).map((k) => ({
            value: k,
            label: CHARGE_KEY_LABELS[k],
            hint: KEY_HINTS[k],
          }))}
        />
      )}
    </>
  );
}

export function ModeStep({ onCommit }: { onCommit: () => void }) {
  const [mode, setMode] = useStored(settings.writingMode);
  return (
    <>
      <Heading id="mode-title" title="When you pick a rewrite">
        What happens to the text you wrote. Each rewrite still offers the other two.
      </Heading>
      {mode && (
        <Choices<settings.WritingMode>
          labelledBy="mode-title"
          value={mode}
          onChange={setMode}
          onCommit={onCommit}
          options={[
            { value: "replace", label: "Replace your text", hint: "Most people pick this" },
            { value: "insert", label: "Insert, keep yours", hint: "Goes in at the caret" },
            {
              value: "copy",
              label: "Copy",
              hint: `${copyLeaves().replace(/^./, (c) => c.toUpperCase())} is left alone`,
            },
          ]}
        />
      )}
    </>
  );
}

export function ThemeStep({ onCommit }: { onCommit: () => void }) {
  const [theme, setTheme] = useStored(settings.theme);
  // Desktop has no sites to match, so "page" would only mean the system.
  const desktop = host().kind === "desktop";
  return (
    <>
      <Heading id="theme-title" title="Light or dark?">
        {desktop
          ? "For the suggestions at your words and Settings."
          : "For the suggestions under your words, the toolbar button and Settings."}
      </Heading>
      {theme && (
        <Choices<settings.ThemeSetting>
          labelledBy="theme-title"
          value={theme}
          onChange={setTheme}
          onCommit={onCommit}
          options={(
            [
              { value: "system", label: "Match my computer", hint: "Switches with it" },
              { value: "page", label: "Match each site", hint: "Dark on dark sites" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ] satisfies Option<settings.ThemeSetting>[]
          ).filter((o) => !desktop || o.value !== "page")}
        />
      )}
    </>
  );
}

export function TryStep() {
  const [rewrites] = useStored(settings.rewritesEnabled);
  const [key] = useStored(settings.chargeKey);
  return (
    <>
      <Heading id="try-title" title="Try it here">
        Type a word wrong, like <span className="font-medium text-foreground">recieve</span>, then press Tab and Enter.
        {rewrites !== false && ` Or write a sentence and hold ${CHARGE_KEY_LABELS[key ?? "Alt"]}.`}
      </Heading>
      <div className="mt-5">
        <Practice placeholder="Start typing…" />
      </div>
      {host().kind === "desktop" ? (
        <p className="mt-4 text-[13px] leading-5 text-pretty text-muted-foreground">{trayHint()}</p>
      ) : (
        <PinHint />
      )}
    </>
  );
}

function PinHint() {
  return (
    <p className="mt-4 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] leading-5 text-muted-foreground">
      To keep Pebble one click away, open
      <IconPuzzle aria-label="Extensions" className="size-4 text-foreground" stroke={1.75} />
      in the toolbar and press
      <IconPin aria-label="Pin" className="size-4 text-foreground" stroke={1.75} />
      next to Pebble.
    </p>
  );
}

// ---- Pieces --------------------------------------------------------------------
