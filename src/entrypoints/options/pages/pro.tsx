import { IconCheck, IconMinus } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { BuyButtons, FeatureList, ProHero } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { request } from "@/lib/messages";
import { FREE_LIMITS, PRICE, usePro } from "@/lib/pro";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";
import { Group, PANEL, Row } from "../layout";

/** What each plan has, row by row. A string is a limit; true and false are yes and no. */
const COMPARE: { label: string; free: boolean | string; pro: boolean | string }[] = [
  { label: "Spelling suggestions as you type", free: true, pro: true },
  { label: "AI rewrites and the Composer", free: true, pro: true },
  { label: "Personal word list", free: true, pro: true },
  { label: "Backup file", free: true, pro: true },
  { label: "Styles", free: `${FREE_LIMITS.styles}`, pro: "Unlimited" },
  { label: "Snippets", free: `${FREE_LIMITS.snippets}`, pro: "Unlimited" },
  { label: "Styles per site", free: false, pro: true },
  { label: "Spelling languages", free: "English", pro: "English + 18" },
  { label: "Sync across Chrome", free: false, pro: true },
];

export function ProPage() {
  const pro = usePro();
  const [license] = useStored(settings.license);
  if (pro === undefined) return null;

  return (
    <>
      <div className="overflow-hidden rounded-2xl ring-1 ring-border">
        <ProHero title={pro ? "You have Pebble Pro" : "Pebble, all the way"} price={false} className="px-8 pt-9 pb-8">
          {pro
            ? "Every Pro feature is on in this browser. Thank you for backing an independent tool."
            : `Everything you use today stays free. Pro adds the parts that make Pebble fit how you write, for ${PRICE}, once.`}
        </ProHero>
        {!pro && (
          <div className="bg-card px-8 pt-6 pb-7">
            <BuyButtons className="max-w-[340px]" align="start" />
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
          <section className="flex flex-col gap-3" aria-labelledby="compare">
            <h2 id="compare" className="px-0.5 text-[14px] font-semibold tracking-[-0.01em]">
              Free and Pro
            </h2>
            <div className={PANEL}>
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-border text-left text-[12px] text-muted-foreground">
                    <th scope="col" className="px-4 py-2.5 font-medium">
                      <span className="sr-only">Feature</span>
                    </th>
                    <th scope="col" className="w-[120px] px-4 py-2.5 font-medium">
                      Free
                    </th>
                    <th scope="col" className="w-[140px] px-4 py-2.5 font-medium text-foreground">
                      Pro
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {COMPARE.map((row) => (
                    <tr key={row.label}>
                      <th scope="row" className="px-4 py-2.5 text-left font-normal">
                        {row.label}
                      </th>
                      <td className="px-4 py-2.5 text-muted-foreground">
                        <Cell value={row.free} />
                      </td>
                      <td className="bg-primary/[0.035] px-4 py-2.5 font-medium dark:bg-primary/[0.07]">
                        <Cell value={row.pro} strong />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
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
        </>
      )}
    </>
  );
}

function Cell({ value, strong }: { value: boolean | string; strong?: boolean }) {
  if (value === true)
    return <IconCheck aria-label="Included" className={cn("size-4", strong ? "text-primary" : "")} stroke={2.25} />;
  if (value === false) return <IconMinus aria-label="Not included" className="size-4 opacity-50" stroke={2} />;
  return <span>{value}</span>;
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
