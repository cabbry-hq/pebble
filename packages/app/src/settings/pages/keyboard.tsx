import { IconArrowBackUp } from "@tabler/icons-react";
import {
  useAppHotkeyList,
  useCustomHotkeys,
  useHotkeyRecorder,
  type AppHotkeyId,
  type Hotkey,
} from "@tanstack/react-hotkeys";
import { useState } from "react";
import { InlineSlider } from "@/components/motion/range-slider-inline";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { host } from "@/lib/host";
import { CHARGE_KEY_LABELS, KeyCaps } from "@/lib/keys";
import * as settings from "@/lib/storage";
import { useDraft } from "@/lib/use-draft";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { Group, PageHeader, Row, Shortcut } from "../layout";

export function KeyboardPage() {
  // On desktop the keys are kept from other apps before they see them, and those are fixed.
  const desktop = host().kind === "desktop";
  return (
    <>
      <PageHeader title="Keyboard">
        How you trigger rewrites and pick suggestions.{!desktop && " Click a shortcut to record a new one."}
      </PageHeader>
      <ChargeGroup />
      {desktop ? <DesktopKeysGroup /> : <ShortcutsGroup />}
      <FixedKeysGroup />
    </>
  );
}

const DESKTOP_KEYS: { keys: string[][]; name: string }[] = [
  { keys: [["Tab"]], name: "Pick mode / next suggestion" },
  { keys: [["Shift+Tab"]], name: "Previous suggestion" },
  { keys: [["Escape"]], name: "Dismiss the Island" },
];

function DesktopKeysGroup() {
  return (
    <Group title="Shortcuts">
      {DESKTOP_KEYS.map((row) => (
        <FixedRow key={row.name} {...row} />
      ))}
    </Group>
  );
}

function ChargeGroup() {
  const [key, setKey] = useStored(settings.chargeKey);
  const [ms, setMs] = useStored(settings.chargeMs);
  // Saved once the slider rests; leaving the page mid-drag still saves.
  const { value: shown, set: setShown } = useDraft(ms ?? 1000, setMs, { delay: 250 });
  return (
    <Group
      title="Charge"
      description="Hold the key while the Island fills to get rewrites. Let go early to type an instruction instead."
    >
      <Row label="Charge key">
        <Select value={key ?? "Alt"} onValueChange={(v) => v && setKey(v)} items={CHARGE_KEY_LABELS}>
          <SelectTrigger className="w-[180px]">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(CHARGE_KEY_LABELS) as settings.ChargeKey[]).map((k) => (
              <SelectItem key={k} value={k}>
                {CHARGE_KEY_LABELS[k]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      <Row label="Hold for" hint="Long enough that a stray tap never sends a request." stacked>
        <InlineSlider
          label="Hold"
          min={0.4}
          max={2}
          step={0.05}
          value={shown / 1000}
          format={(v) => `${v.toFixed(2)} s`}
          formatValueText={(v) => `${v.toFixed(2)} seconds`}
          onValueChange={(v) => setShown(Math.round(v * 1000))}
        />
      </Row>
    </Group>
  );
}

function ShortcutsGroup() {
  const items = useAppHotkeyList();
  const { resetCustomHotkeys, customHotkeys } = useCustomHotkeys();
  // Only shortcuts that still exist: a saved key for a removed one changes nothing.
  const changed = items.some(({ appHotkey }) => appHotkey.id in customHotkeys);
  return (
    <Group
      title="Shortcuts"
      description={
        <>
          While recording, <KeyCaps hotkey="Escape" /> cancels and <KeyCaps hotkey="Backspace" /> leaves the action
          without a shortcut.
        </>
      }
    >
      {items.map(({ appHotkey }) => (
        <HotkeyRow
          key={appHotkey.id}
          id={appHotkey.id}
          name={appHotkey.meta?.name ?? appHotkey.id}
          hotkey={appHotkey.hotkey}
          isDefault={!(appHotkey.id in customHotkeys)}
        />
      ))}
      {changed && (
        <div className="flex justify-end px-3 py-2">
          <Button variant="ghost" size="sm" onClick={resetCustomHotkeys}>
            <IconArrowBackUp data-icon="inline-start" /> Restore all defaults
          </Button>
        </div>
      )}
    </Group>
  );
}

function HotkeyRow({
  id,
  name,
  hotkey,
  isDefault,
}: {
  id: AppHotkeyId;
  name: string;
  hotkey: Hotkey | null;
  isDefault: boolean;
}) {
  const { setCustomHotkey, resetCustomHotkey } = useCustomHotkeys();
  const [rejection, setRejection] = useState<string | null>(null);
  const recorder = useHotkeyRecorder({
    detectConflicts: true,
    onReject: (r) => setRejection(r.message),
    onRecord: (next) => {
      const conflicts = setCustomHotkey(id, next);
      setRejection(conflicts.length ? `Already used by “${conflicts[0]?.meta?.name ?? conflicts[0]?.id}”.` : null);
    },
    onClear: () => {
      setCustomHotkey(id, null);
      recorder.stopRecording();
    },
    onCancel: () => setRejection(null),
  });
  return (
    <Row label={name} hint={rejection ? <span className="text-destructive">{rejection}</span> : undefined}>
      <div className="flex shrink-0 items-center gap-1.5">
        {!isDefault && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Restore the default shortcut for ${name}`}
            onClick={() => resetCustomHotkey(id)}
          >
            <IconArrowBackUp />
          </Button>
        )}
        <button
          type="button"
          aria-label={recorder.isRecording ? "Recording: press the new shortcut" : `Change shortcut for ${name}`}
          onClick={() => {
            setRejection(null);
            if (recorder.isRecording) recorder.cancelRecording();
            else recorder.startRecording();
          }}
          className={cn(
            "-mr-1 flex h-8 items-center justify-center rounded-lg px-1 text-[13px] ring-1 ring-transparent outline-none hover:ring-foreground/10",
            "transition-[background-color,box-shadow] duration-150 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
            recorder.isRecording && "bg-primary/10 ring-2 ring-primary dark:bg-primary/20",
          )}
        >
          {recorder.isRecording ? (
            <span className="px-1.5 text-primary">Press keys…</span>
          ) : hotkey ? (
            <Shortcut hotkey={hotkey} />
          ) : (
            <span className="px-1.5 text-muted-foreground">None</span>
          )}
        </button>
      </div>
    </Row>
  );
}

const FIXED: { keys: string[][]; name: string; range?: boolean }[] = [
  { keys: [["1"], ["9"]], name: "Choose a numbered suggestion", range: true },
  { keys: [["Enter"]], name: "Accept the highlighted suggestion" },
  { keys: [["Space"]], name: "Accept it and keep typing" },
];
const FIXED_REWRITES: { keys: string[][]; name: string; range?: boolean }[] = [
  { keys: [["1"], ["3"]], name: "Apply a numbered rewrite", range: true },
  { keys: [["ArrowUp"], ["ArrowDown"]], name: "Move between rewrites" },
  { keys: [["Tab"]], name: "Cycle through rewrites (Shift+Tab goes back)" },
  { keys: [["Enter"]], name: "Apply the highlighted rewrite" },
];

function FixedKeysGroup() {
  return (
    <>
      <Group
        title="While picking a suggestion"
        description="Only active after you press the Pick mode key, so numbers and Enter type normally the rest of the time. With “Select the first suggestion” on, Enter takes the first one without it."
      >
        {FIXED.map((row) => (
          <FixedRow key={row.name} {...row} />
        ))}
      </Group>
      <Group
        title="While rewrites are showing"
        description="Typing anything else turns the Island into an instruction box to refine them."
      >
        {FIXED_REWRITES.map((row) => (
          <FixedRow key={row.name} {...row} />
        ))}
      </Group>
    </>
  );
}

/** A range ("1 – 9"), a pair (↑ ↓) or a single key, as keycaps. */
function FixedRow({ keys, name, range }: { keys: string[][]; name: string; range?: boolean }) {
  return (
    <Row label={<span className="font-normal">{name}</span>}>
      <span className="flex shrink-0 items-center gap-1.5 text-[12px] text-muted-foreground">
        {keys.map((group, i) => (
          <span key={i} className="flex items-center gap-1.5">
            {i > 0 && range && <span aria-label="to">–</span>}
            {group.map((k) => (
              <KeyCaps key={k} hotkey={k as Hotkey} />
            ))}
          </span>
        ))}
      </span>
    </Row>
  );
}
