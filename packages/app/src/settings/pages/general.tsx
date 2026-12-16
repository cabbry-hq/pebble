import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useId, useState } from "react";
import { AccessibilityNote } from "@/components/accessibility-note";
import { InlineSlider } from "@/components/motion/range-slider-inline";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { host } from "@/lib/host";
import { CHARGE_KEY_LABELS } from "@/lib/keys";
import { ENGLISH_VARIANTS, type EnglishVariant } from "@/lib/marks/dialect";
import * as settings from "@/lib/storage";
import { useDraft } from "@/lib/use-draft";
import { useStored } from "@/lib/use-stored";
import { automaticEnglish, startAtLoginLabel, trayPlace } from "@/lib/wording";
import { Group, PageHeader, Row } from "../layout";
import { ElectronAppsGroup } from "./electron-apps";
import { MARK_STYLE_LABELS, MarkSample } from "./mark-sample";

const route = getRouteApi("/general");

const ENGLISH_LABELS: Record<EnglishVariant, string> = {
  auto: "Automatic",
  us: "American",
  gb: "British",
  au: "Australian",
  ca: "Canadian",
  in: "Indian",
};

/** How long typing pauses before the Candidates show. Saved once the slider rests. */
function SuggestDelayRow({ disabled }: { disabled: boolean }) {
  const [ms, setMs] = useStored(settings.suggestDelayMs);
  const { value: shown, set: setShown } = useDraft(ms ?? 280, setMs, { delay: 250 });
  return (
    <Row
      label="Show suggestions after"
      hint="How long you pause typing before they show for a word. Then they follow every letter."
      stacked
    >
      <InlineSlider
        label="Pause"
        min={0}
        max={settings.SUGGEST_DELAY_MAX_MS / 1000}
        step={0.05}
        value={shown / 1000}
        disabled={disabled}
        format={(v) => (v === 0 ? "No pause" : `${v.toFixed(2)} s`)}
        formatValueText={(v) => (v === 0 ? "No pause" : `${v.toFixed(2)} seconds`)}
        onValueChange={(v) => setShown(Math.round(v * 1000))}
      />
    </Row>
  );
}

export function GeneralPage() {
  const { focus } = route.useSearch();
  const [candidates, setCandidates] = useStored(settings.candidatesEnabled);
  const [rewrites, setRewrites] = useStored(settings.rewritesEnabled);
  const [chargeKey] = useStored(settings.chargeKey);
  const [autoSelect, setAutoSelect] = useStored(settings.autoSelectFirst);
  const [marks, setMarks] = useStored(settings.marksEnabled);
  const [grammar, setGrammar] = useStored(settings.grammarEnabled);
  const [markStyle, setMarkStyle] = useStored(settings.markStyle);
  const [variant, setVariant] = useStored(settings.englishVariant);
  const spellingId = useId();
  const marksId = useId();
  const grammarId = useId();
  const autoSelectId = useId();
  const rewritesId = useId();

  useEffect(() => {
    if (focus !== "rewrites") return;
    const el = document.getElementById(rewritesId);
    el?.scrollIntoView({ block: "center" });
    el?.focus({ preventScroll: true });
  }, [focus, rewritesId]);

  return (
    <>
      <PageHeader title="General">Choose what shows up while you write, and where.</PageHeader>
      <AccessibilityNote className="mb-6" />

      <Group title="While you type">
        <Row
          htmlFor={spellingId}
          label="Spelling suggestions"
          hint="Corrections and completions under the word you're typing. Works offline."
        >
          <Switch id={spellingId} checked={candidates ?? true} onCheckedChange={setCandidates} />
        </Row>
        <Row
          htmlFor={autoSelectId}
          label="Select the first suggestion"
          hint={
            <>
              <Kbd>Enter</Kbd> takes it as soon as it shows, instead of starting a new line or sending.
            </>
          }
        >
          <Switch
            id={autoSelectId}
            checked={autoSelect ?? false}
            disabled={candidates === false}
            onCheckedChange={setAutoSelect}
          />
        </Row>
        <SuggestDelayRow disabled={candidates === false} />
        <Row
          htmlFor={marksId}
          label="Underline mistakes"
          hint="A line under misspelled words in the box you're writing in. Point at one, or move the caret into it, for fixes."
        >
          <Switch id={marksId} checked={marks ?? true} onCheckedChange={setMarks} />
        </Row>
        <Row label="Underline style" hint="How the line under a mistake looks.">
          <Select
            value={markStyle ?? "line"}
            onValueChange={(v) => v && setMarkStyle(v)}
            items={MARK_STYLE_LABELS}
            disabled={marks === false}
          >
            <SelectTrigger className="w-[200px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {settings.MARK_STYLES.map((style) => (
                <SelectItem key={style} value={style}>
                  <span className="w-16">
                    <MarkSample style={style} />
                  </span>
                  {MARK_STYLE_LABELS[style]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row
          htmlFor={grammarId}
          label="Grammar"
          hint="Also underline slips like “their is” or “he go”, in English. Checked on this device."
        >
          <Switch id={grammarId} checked={grammar ?? true} disabled={marks === false} onCheckedChange={setGrammar} />
        </Row>
        <Row label="English" hint={automaticEnglish()}>
          <Select
            value={variant ?? "auto"}
            onValueChange={(v) => v && setVariant(v)}
            items={ENGLISH_LABELS}
            disabled={marks === false || grammar === false}
          >
            <SelectTrigger className="w-[200px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ENGLISH_VARIANTS.map((v) => (
                <SelectItem key={v} value={v}>
                  {ENGLISH_LABELS[v]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row
          htmlFor={rewritesId}
          highlighted={focus === "rewrites"}
          label="AI rewrites"
          hint={
            <>
              Hold <Kbd>{CHARGE_KEY_LABELS[chargeKey ?? "Alt"]}</Kbd> in a text box for rewrites; tap it to type an
              instruction first.
            </>
          }
        >
          <Switch id={rewritesId} checked={rewrites ?? true} onCheckedChange={setRewrites} />
        </Row>
      </Group>

      <SitesGroup />
      <ElectronAppsGroup />

      <MoreGroup />
    </>
  );
}

const desktop = () => host().kind === "desktop";

/** Tips (on sites, so not on desktop), starting with the computer (desktop only), and setup again. */
function MoreGroup() {
  const [enabled, setEnabled] = useStored(settings.tipsEnabled);
  const id = useId();
  return (
    <Group title="More">
      {!desktop() && (
        <Row
          htmlFor={id}
          label="Tips on sites"
          hint="Now and then, after you finish something, a short card about a feature that would help there. Days apart at most."
        >
          <Switch id={id} checked={enabled ?? true} onCheckedChange={setEnabled} />
        </Row>
      )}
      <StartAtLoginRow />
      <Row label="Setup" hint="The questions from when you installed Pebble, one at a time.">
        <Button variant="outline" size="sm" onClick={() => void host().openOnboarding()}>
          Run setup again
        </Button>
      </Row>
    </Group>
  );
}

/** Desktop: Pebble starts when you sign in to the computer. */
function StartAtLoginRow() {
  const startAtLogin = host().startAtLogin;
  const [on, setOn] = useState<boolean | null>(null);
  const [refused, setRefused] = useState<string | null>(null);
  const id = useId();
  useEffect(() => {
    void startAtLogin?.get().then(setOn, () => setOn(false));
  }, [startAtLogin]);
  if (!startAtLogin) return null;
  const change = (next: boolean) => {
    setOn(next);
    setRefused(null);
    // The system can refuse (a policy on Windows; on a Mac, Pebble still on its disk image): show why, and what it kept.
    startAtLogin.set(next).catch((error: unknown) => {
      setRefused(error instanceof Error ? error.message : String(error));
      void startAtLogin.get().then(setOn, () => {});
    });
  };
  const hint = refused ? (
    <span className="text-destructive" aria-live="polite">
      {refused}
    </span>
  ) : (
    "Pebble opens by itself when you sign in, ready in every app."
  );
  return (
    <Row htmlFor={id} label={startAtLoginLabel()} hint={hint}>
      <Switch id={id} checked={on ?? false} disabled={on === null} onCheckedChange={change} />
    </Row>
  );
}

function SitesGroup() {
  const [sites, setSites] = useStored(settings.disabledSites);
  const [names] = useStored(settings.appNames);
  const title = desktop() ? "Apps where Pebble is off" : "Sites where Pebble is off";
  const description = desktop()
    ? `Turn Pebble off for an app from its icon ${trayPlace()}, while you're in that app.`
    : "Turn Pebble off for a site from the toolbar popup.";
  // Nothing turned off: one quiet line, not an empty card.
  if (sites && sites.length === 0)
    return (
      <section className="flex flex-col gap-0.5">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">{title}</h2>
        <p className="text-[13px] leading-5 text-pretty text-muted-foreground">None. {description}</p>
      </section>
    );
  return (
    <Group title={title} description={description}>
      {(sites ?? []).map((site) => (
        <Row key={site} label={<span className="font-normal tabular-nums">{names?.[site] ?? site}</span>}>
          <Button variant="ghost" size="sm" onClick={() => setSites((sites ?? []).filter((s) => s !== site))}>
            Turn back on
          </Button>
        </Row>
      ))}
    </Group>
  );
}
