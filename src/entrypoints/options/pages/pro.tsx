import { IconChevronRight, IconPalette, IconWorld } from "@tabler/icons-react";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { BuyButtons, FeatureList, ProHero } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { request } from "@/lib/messages";
import { PRICE, PRO_PITCH, type ProFeature, usePro } from "@/lib/pro";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { Group, PANEL, Row } from "../layout";

export function ProPage() {
  const pro = usePro();
  const [license] = useStored(settings.license);
  if (pro === undefined) return null;

  return (
    <>
      <div className="overflow-hidden rounded-2xl ring-1 ring-border">
        <ProHero title={pro ? "You have Pebble Pro" : "Pebble Pro"}
          price={false}
          className="px-6 pt-8 pb-7"
          aside={<SiteStyles />}
        >
          {pro
            ? "Thank you for backing an independent tool."
            : `${PRO_PITCH} Everything you use today stays free.`}
        </ProHero>
        {!pro && (
          <div className="bg-card px-6 pt-5 pb-6">
            <BuyButtons align="row" />
          </div>
        )}
      </div>

      {pro && (
        <Group title="Your purchase">
          {license?.email && <Row label="Paid with">{<Value>{license.email}</Value>}</Row>}
          {license?.paidAt && (
            <Row label="Since">
              <Value>{new Date(license.paidAt).toLocaleDateString(undefined, { dateStyle: "long" })}</Value>
            </Row>
          )}
          <Row label="Receipt and devices" hint="See your receipt, or sign in on another browser.">
            <Button size="sm" variant="outline" onClick={() => void request("pro:restore", null)}>
              Open
            </Button>
          </Row>
        </Group>
      )}
      <section className="flex flex-col gap-3">
        <h2 className="text-[14px] font-semibold tracking-[-0.01em]">{pro ? "Included with Pro" : "What Pro adds"}</h2>
        <div className={cn(PANEL, pro ? "px-4 py-4" : "px-6 py-5")}>
          <FeatureList action={pro ? (id) => <SetUp feature={id} /> : undefined} />
        </div>
      </section>

      {!pro && (
        <>
          <Group title="Questions">
            <Faq q="Is it really one payment?">Yes. {PRICE} once, no subscription. Pro features added later are included.</Faq>
            <Faq q="Does the free version expire?">
              No. Spelling, rewrites, the Composer and your words stay free for good.
            </Faq>
            <Faq q="Does Pro include the AI?">
              No. Rewrites run on your own ChatGPT plan or OpenRouter key, with their limits and any costs. Pro adds
              to what Pebble does with them.
            </Faq>
            <Faq q="What if I paid on another computer?">
              Choose Restore a purchase and sign in with the email you paid with.
            </Faq>
            <Faq q="Who handles the payment?">ExtensionPay with Stripe. Pebble never sees your card.</Faq>
          </Group>
          <div className={cn(PANEL, "px-6 py-4")}>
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
    <div className="flex flex-col gap-1 px-6 py-3.5">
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

/** Where a feature stands for an owner: what's in use, or "Set up" if it's new. */
function SetUp({ feature }: { feature: ProFeature }) {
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
      className="flex items-center gap-0.5 rounded-sm text-[13px] font-medium text-muted-foreground tabular-nums outline-none transition-[color] duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      {label}
      <IconChevronRight className="size-3.5" stroke={2} />
    </Link>
  );
}

/** Styles per site, as the hero's picture: each site with the Style its rewrites use. */
function SiteStyles() {
  return (
    <div aria-hidden className="pointer-events-none absolute top-1/2 right-8 hidden -translate-y-1/2 flex-col items-start gap-2 lg:flex">
      {[
        ["app.slack.com", "Casual"],
        ["linkedin.com", "Professional"],
      ].map(([site, style], i) => (
        <div
          key={site}
          className="flex h-9 items-center gap-2.5 rounded-full bg-white py-1 pr-1 pl-3 text-[12.5px] text-[#1b2333] shadow-[0_10px_24px_-10px_rgb(8_20_63/0.6),0_1px_2px_rgb(8_20_63/0.2)]"
          style={{ marginLeft: i * 36 }}
        >
          <IconWorld className="size-3.5 text-[#5b6578]" stroke={1.75} />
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
