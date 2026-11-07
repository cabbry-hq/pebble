import type { ReactNode } from "react";
import { BuyButtons, FeatureList, ProHero } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { request } from "@/lib/messages";
import { PRICE, PRO_PITCH, usePro } from "@/lib/pro";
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
        <ProHero title={pro ? "You have Pebble Pro" : "Pebble Pro"} price={false} className="px-8 pt-9 pb-8">
          {pro
            ? "Pebble Pro is unlocked in this browser. Thank you for backing an independent tool."
            : `${PRO_PITCH} Everything you use today stays free.`}
        </ProHero>
        {!pro && (
          <div className="bg-card px-8 pt-6 pb-7">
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
        <h2 className="px-0.5 text-[14px] font-semibold tracking-[-0.01em]">{pro ? "Included with Pro" : "What Pro adds"}</h2>
        <div className={cn(PANEL, "px-5 py-5")}>
          <FeatureList />
        </div>
      </section>

      {!pro && (
        <>
          <Group title="Questions">
            <Faq q="Is it really one payment?">Yes. {PRICE} once, no subscription. Pro features added later are included.</Faq>
            <Faq q="Does the free version expire?">
              No. Spelling, rewrites, the Composer and your words stay free for good.
            </Faq>
            <Faq q="I paid on another computer.">
              Choose Restore a purchase and sign in with the email you paid with.
            </Faq>
            <Faq q="Who handles the payment?">ExtensionPay with Stripe. Pebble never sees your card.</Faq>
          </Group>
          <div className={cn(PANEL, "px-5 py-4")}>
            <BuyButtons align="row" />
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
