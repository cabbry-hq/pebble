import { IconAppWindow, IconChevronRight, IconPalette, IconWorld } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { BuyButtons, PRO_FEATURES, ProHero } from "@/components/pro";
import { ProConfetti } from "@/components/pro-confetti";
import { Button } from "@/components/ui/button";
import { host } from "@/lib/host";
import { request } from "@/lib/messages";
import { PRICE, PRO_PITCH, type ProFeature, usePro } from "@/lib/pro";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { thisPlace } from "@/lib/wording";
import { Group, PANEL, Row } from "../layout";

export function ProPage() {
  const pro = usePro();
  const [license] = useStored(settings.license);
  if (pro === undefined) return null;

  return (
    <>
      <ProConfetti className="fixed z-50" />
      <div className="overflow-hidden rounded-2xl ring-1 ring-border">
        <ProHero
          title={pro ? "You have Pebble Pro" : "Pebble Pro"}
          price={false}
          className="px-6 pt-8 pb-7"
          aside={<SiteStyles />}
        >
          {pro ? "Thank you for backing an independent tool." : `${PRO_PITCH} Everything you use today stays free.`}
        </ProHero>
        {!pro && (
          <div className="bg-card px-6 pt-5 pb-6">
            <BuyButtons align="row" />
          </div>
        )}
      </div>

      {pro && license?.source !== "test" && (
        <Group title="Your purchase">
          {license?.displayKey && (
            <Row label="License key">
              <Value>{license.displayKey}</Value>
            </Row>
          )}
          <Row
            label="Receipt and key"
            hint="Polar's page for your purchase: the receipt, the full key and where it's used."
          >
            <Button size="sm" variant="outline" onClick={() => void request("pro:portal", null)}>
              Open
            </Button>
          </Row>
          <Row
            label={`Remove from ${thisPlace()}`}
            hint={`Frees ${thisPlace()}'s place on your key. Paste the key again to undo.`}
          >
            <Button size="sm" variant="outline" onClick={() => void request("pro:remove", null)}>
              Remove
            </Button>
          </Row>
        </Group>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">{pro ? "Included with Pro" : "What Pro adds"}</h2>
        {pro ? (
          <div className={PANEL}>
            {PRO_FEATURES.map((f) => (
              <OwnedFeature key={f.id} feature={f} />
            ))}
          </div>
        ) : (
          <div className={PANEL}>
            {PRO_FEATURES.map((f) => (
              <div key={f.id} className="flex items-center gap-3 px-4 py-3">
                <FeatureBody feature={f} />
              </div>
            ))}
          </div>
        )}
      </section>

      {!pro && (
        <>
          <Group title="Questions">
            <Faq q="Is it really one payment?">
              Yes. {PRICE} once, no subscription. Pro features added later are included.
            </Faq>
            <Faq q="Does the free version expire?">
              No. Spelling, rewrites, the Composer and your words stay free for good.
            </Faq>
            <Faq q="Does Pro include the AI?">
              No. Rewrites run on your own ChatGPT plan or OpenRouter key, with their limits and any costs. Pro adds to
              what Pebble does with them.
            </Faq>
            <Faq q="What if I paid on another computer?">
              Choose I have a key and paste the license key from Polar's email. Lost the email? Polar's customer portal
              shows your key.
            </Faq>
            <Faq q="Who handles the payment?">
              Polar. They sell Pro for Pebble, so they handle your card, the receipt and any sales tax. Pebble never
              sees your card.
            </Faq>
          </Group>
          <div className={cn(PANEL, "px-4 py-4")}>
            <BuyButtons align="row" note="Yours for good, with every Pro feature added later." />
          </div>
        </>
      )}
    </>
  );
}

const Value = ({ children }: { children: ReactNode }) => (
  <span className="text-[13px] text-muted-foreground">{children}</span>
);

function Faq({ q, children }: { q: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1 px-4 py-3.5">
      <span className="text-[13.5px] font-medium">{q}</span>
      <span className="text-[13px] leading-[1.5] text-pretty text-muted-foreground">{children}</span>
    </div>
  );
}

/** Where each Pro feature is set up. */
const SET_UP: Record<ProFeature, "/styles" | "/snippets" | "/languages" | "/backup"> = {
  "site-styles": "/styles",
  styles: "/styles",
  languages: "/languages",
  snippets: "/snippets",
  sync: "/backup",
};

/** A Pro feature's icon, name and one line on it. */
function FeatureBody({ feature: { icon: FeatureIcon, title, body } }: { feature: (typeof PRO_FEATURES)[number] }) {
  return (
    <>
      <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-primary/[0.08] text-primary dark:bg-primary/[0.16] dark:text-[oklch(0.78_0.12_256)]">
        <FeatureIcon className="size-4" stroke={1.75} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-[13.5px] font-medium">{title}</span>
        <span className="text-[12.5px] leading-[1.45] text-muted-foreground">{body}</span>
      </span>
    </>
  );
}

/** A feature an owner has: what it is, what's in use, and the way to it. */
function OwnedFeature({ feature: f }: { feature: (typeof PRO_FEATURES)[number] }) {
  const feature = f.id;
  const [styles] = useStored(settings.styles);
  const [sites] = useStored(settings.siteStyles);
  const [snippets] = useStored(settings.snippets);
  const [languages] = useStored(settings.languages);
  const [sync] = useStored(settings.syncEnabled);
  const count = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : "Set up");
  const label = {
    "site-styles": count(Object.keys(sites ?? {}).length, "site", "sites"),
    styles: count(styles?.length ?? 0, "Style", "Styles"),
    languages: count(languages?.length ?? 0, "language", "languages"),
    snippets: count(snippets?.length ?? 0, "Snippet", "Snippets"),
    sync: sync ? "On" : "Turn on",
  }[feature];
  return (
    <Link
      to={SET_UP[feature]}
      className="group flex items-center gap-3 px-4 py-3 transition-[background-color] duration-150 outline-none hover:bg-foreground/[0.025] focus-visible:bg-foreground/[0.035] dark:hover:bg-white/[0.03]"
    >
      <FeatureBody feature={f} />
      <span className="flex shrink-0 items-center gap-0.5 text-[13px] text-muted-foreground tabular-nums transition-[color] duration-150 group-hover:text-foreground">
        {label}
        <IconChevronRight className="-mr-1 size-3.5" stroke={2} />
      </span>
    </Link>
  );
}

/** Styles per site (per app on desktop), as the hero's picture: each with the Style its rewrites use. */
function SiteStyles() {
  const desktop = host().kind === "desktop";
  const Place = desktop ? IconAppWindow : IconWorld;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute top-1/2 right-8 hidden -translate-y-1/2 flex-col items-start gap-2 lg:flex"
    >
      {(desktop
        ? [
            ["Slack", "Casual"],
            ["Outlook", "Professional"],
          ]
        : [
            ["app.slack.com", "Casual"],
            ["linkedin.com", "Professional"],
          ]
      ).map(([site, style], i) => (
        <div
          key={site}
          className="flex h-9 items-center gap-2.5 rounded-full bg-white py-1 pr-1 pl-3 text-[12.5px] text-[#1b2333] shadow-[0_10px_24px_-10px_rgb(8_20_63/0.6),0_1px_2px_rgb(8_20_63/0.2)]"
          style={{ marginLeft: i * 36 }}
        >
          <Place className="size-3.5 text-[#5b6578]" stroke={1.75} />
          <span className="tabular-nums">{site}</span>
          <span className="flex h-7 items-center gap-1.5 rounded-full bg-[#eef2fb] px-2.5 font-medium text-[#2450BE]">
            <IconPalette className="size-3.5" stroke={1.75} />
            {style}
          </span>
        </div>
      ))}
    </div>
  );
}
