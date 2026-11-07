import { getRouteApi } from "@tanstack/react-router";
import { useEffect, useId } from "react";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { CHARGE_KEY_LABELS } from "@/lib/keys";
import { ENGLISH_VARIANTS, type EnglishVariant } from "@/lib/marks/dialect";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { Group, PageHeader, Row } from "../layout";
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

export function GeneralPage() {
  const { focus } = route.useSearch();
  const [candidates, setCandidates] = useStored(settings.candidatesEnabled);
  const [rewrites, setRewrites] = useStored(settings.rewritesEnabled);
  const [chargeKey] = useStored(settings.chargeKey);
  const [autoSelect, setAutoSelect] = useStored(settings.autoSelectFirst);
  const [marks, setMarks] = useStored(settings.marksEnabled);
  const [grammar, setGrammar] = useStored(settings.grammarEnabled);
  const [model, setModel] = useStored(settings.grammarModelEnabled);
  const [markStyle, setMarkStyle] = useStored(settings.markStyle);
  const [variant, setVariant] = useStored(settings.englishVariant);
  const spellingId = useId();
  const marksId = useId();
  const grammarId = useId();
  const modelId = useId();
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
        <Row
          htmlFor={modelId}
          label="Extra grammar check"
          hint="A small model on this device that also catches mixed-up words (“then” for “than”) and verbs that don't match (“the list of items are”). With the Spanish pack it checks Spanish grammar too. Experimental."
        >
          <Switch
            id={modelId}
            checked={model ?? false}
            disabled={marks === false || grammar === false}
            onCheckedChange={setModel}
          />
        </Row>
        <Row
          label="English"
          hint="Whose grammar rules to follow. Automatic goes by the site's language, then your browser's."
        >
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

      <MoreGroup />
    </>
  );
}

/** Tips (now and then, a card on a site about a feature that would help there), and setup again. */
function MoreGroup() {
  const [enabled, setEnabled] = useStored(settings.tipsEnabled);
  const id = useId();
  return (
    <Group title="More">
      <Row
        htmlFor={id}
        label="Tips on sites"
        hint="Now and then, after you finish something, a short card about a feature that would help there. Days apart at most."
      >
        <Switch id={id} checked={enabled ?? true} onCheckedChange={setEnabled} />
      </Row>
      <Row label="Setup" hint="The questions from when you installed Pebble, one at a time.">
        <Button variant="outline" size="sm" nativeButton={false} render={<a href="/onboarding.html" target="_blank" />}>
          Run setup again
        </Button>
      </Row>
    </Group>
  );
}

function SitesGroup() {
  const [sites, setSites] = useStored(settings.disabledSites);
  const description = "Turn Pebble off for a site from the toolbar popup.";
  // Nothing turned off: one quiet line, not an empty card.
  if (sites && sites.length === 0)
    return (
      <section className="flex flex-col gap-0.5">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">Sites where Pebble is off</h2>
        <p className="text-[13px] leading-5 text-pretty text-muted-foreground">None. {description}</p>
      </section>
    );
  return (
    <Group title="Sites where Pebble is off" description={description}>
      {(sites ?? []).map((site) => (
        <Row key={site} label={<span className="font-normal tabular-nums">{site}</span>}>
          <Button variant="ghost" size="sm" onClick={() => setSites((sites ?? []).filter((s) => s !== site))}>
            Turn back on
          </Button>
        </Row>
      ))}
    </Group>
  );
}
