import { Dialog } from "@base-ui/react/dialog";
import { IconCloud, IconLanguage, IconPalette, IconSlash, IconWorld, IconX, type Icon } from "@tabler/icons-react";
import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { ProConfetti } from "@/components/pro-confetti";
import { KeyForm } from "@/components/pro-key";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { browserName, host } from "@/lib/host";
import { request } from "@/lib/messages";
import { FREE_LIMITS, PRICE, type ProFeature, usePro } from "@/lib/pro";
import { cn } from "@/lib/utils";

/** Each Pro feature as the upgrade sheet lists it. */
export const PRO_FEATURES: { id: ProFeature; icon: Icon; title: string; body: string; free?: string }[] = [
  {
    id: "site-styles",
    icon: IconWorld,
    // On desktop a Style goes with an app, not a site.
    get title() {
      return host().kind === "desktop" ? "Styles per app" : "Styles per site";
    },
    get body() {
      return host().kind === "desktop"
        ? "Pick a Style for any app you write in: casual for chat, polished for email."
        : "Pick a Style for any site you write on: casual for chat, polished for email.";
    },
  },
  {
    id: "styles",
    icon: IconPalette,
    title: "Unlimited Styles",
    body: "A Style for every kind of writing. Switch with Tab in the Composer.",
    free: `${FREE_LIMITS.styles} free`,
  },
  {
    id: "languages",
    icon: IconLanguage,
    title: "18 more languages",
    body: "Spelling help in Spanish, French, German and more, next to English.",
  },
  {
    id: "snippets",
    icon: IconSlash,
    title: "Unlimited Snippets",
    body: "Type ;name for an address, a sign-off or a link you use a lot.",
    free: `${FREE_LIMITS.snippets} free`,
  },
  {
    id: "sync",
    icon: IconCloud,
    // Named for the browser Pebble is in, which the host knows once it's set.
    get title() {
      return `Sync across ${browserName()}`;
    },
    get body() {
      return `Words, Styles and Snippets on every ${browserName()} you sign in to.`;
    },
  },
];

/** A small "Pro" mark beside a feature that needs it. */
export function ProBadge({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-[18px] shrink-0 items-center rounded-[5px] px-1.5 text-[11px] leading-none font-semibold text-primary",
        "bg-primary/[0.09] ring-1 ring-primary/20 ring-inset dark:bg-primary/[0.16] dark:text-[oklch(0.78_0.12_256)]",
        className,
      )}
    >
      Pro
    </span>
  );
}

// ---- The upgrade sheet ---------------------------------------------------------

const UpgradeContext = createContext<(feature?: ProFeature) => void>(() => {});

/** Opens the upgrade sheet, leading with the feature that was asked for. */
export const useUpgrade = () => useContext(UpgradeContext);

export function UpgradeProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [feature, setFeature] = useState<ProFeature | undefined>(undefined);
  const show = useCallback((f?: ProFeature) => {
    setFeature(f);
    setOpen(true);
  }, []);
  return (
    <UpgradeContext.Provider value={show}>
      {children}
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Backdrop className="fixed inset-0 z-50 bg-[oklch(0.15_0.02_265/0.38)] backdrop-blur-[2px] transition-opacity duration-200 data-[ending-style]:opacity-0 data-[starting-style]:opacity-0" />
          <Dialog.Popup
            className={cn(
              "fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-32px)] w-[min(440px,calc(100vw-32px))] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl bg-card text-card-foreground outline-none",
              "shadow-[0_24px_64px_-16px_rgb(10_20_60/0.45),0_2px_8px_rgb(10_20_60/0.12)] ring-1 ring-foreground/[0.08]",
              "transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] data-[ending-style]:scale-[0.97] data-[ending-style]:opacity-0 data-[starting-style]:scale-[0.97] data-[starting-style]:opacity-0",
            )}
          >
            <UpgradeSheet feature={feature} onClose={() => setOpen(false)} />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </UpgradeContext.Provider>
  );
}

/**
 * What Pro adds and the way to buy it, leading with the feature that was asked
 * for. The settings pages show it as a dialog; the popup and a Tip on a page
 * show it in place.
 */
export function UpgradeSheet({
  feature,
  onClose,
  then,
  mark,
  pitch,
}: {
  feature?: ProFeature;
  /** Words for this moment in place of the feature's own ("A Style just for Slack"). */
  pitch?: { title: string; body: string };
  onClose: () => void;
  /** Once Pro arrives: the step the writer was about to take, in place of "Done". */
  then?: { label: string; run: () => void };
  /** The pebble mark's image, for pages where the extension's own paths don't load. */
  mark?: string;
}) {
  const pro = usePro();
  const lead = PRO_FEATURES.find((f) => f.id === feature);
  const rest = PRO_FEATURES.filter((f) => f.id !== feature);
  // Fills the height its host allows (a flex column with a max height). When
  // that's short, the hero and list scroll and the buy button stays put; with
  // room to spare there's no scrollbar at all.
  return (
    <div className="flex min-h-0 flex-col">
      <ScrollArea className="peer/scroll flex min-h-0 flex-col">
        <ProHero mark={mark} title={pro ? "You have Pebble Pro" : (pitch?.title ?? lead?.title ?? "Pebble Pro")}>
          {pro
            ? "Every Pro feature is on. Thank you for backing Pebble."
            : (pitch?.body ?? lead?.body ?? "Make Pebble yours.")}
        </ProHero>
        <div className="px-6 pt-5 pb-1">
          <FeatureList features={lead ? rest : PRO_FEATURES} heading={lead ? "Also in Pro" : undefined} />
        </div>
      </ScrollArea>
      <button
        type="button"
        onClick={onClose}
        aria-label="Close"
        className="absolute top-3 right-3 grid size-7 place-items-center rounded-md text-white/75 transition-[background-color,color] duration-150 outline-none hover:bg-white/15 hover:text-white focus-visible:ring-2 focus-visible:ring-white/70"
      >
        <IconX className="size-4" stroke={2} />
      </button>
      {/* A hairline above the button only while the list runs on below it. */}
      <div className="shrink-0 border-t border-transparent px-6 pt-4 pb-6 peer-data-[overflow-y-end]/scroll:border-border">
        {pro ? (
          <Button size="lg" className="h-10 w-full rounded-lg text-[14px]" onClick={then?.run ?? onClose}>
            {then?.label ?? "Done"}
          </Button>
        ) : (
          <BuyButtons />
        )}
      </div>
      <ProConfetti />
    </div>
  );
}

/** The blue band the upgrade sheet and the Pro page open with. */
export function ProHero({
  title,
  children,
  className,
  price = true,
  aside,
  mark = "/icon/96.png",
}: {
  title: string;
  children: ReactNode;
  className?: string;
  /** Something to look at beside the words, where there's room. */
  aside?: ReactNode;
  /** The "$4.99 once" chip; left off where a button already says the price. */
  price?: boolean;
  mark?: string;
}) {
  return (
    <div
      className={cn(
        "relative isolate overflow-hidden bg-[linear-gradient(135deg,#2F68D6_0%,#2450BE_55%,#1D3C96_100%)] px-6 pt-7 pb-6 text-white",
        className,
      )}
    >
      {/* Light from the top-left, the way the pebble mark is lit. */}
      <span
        aria-hidden
        className="pointer-events-none absolute -top-24 -left-16 -z-10 size-72 rounded-full bg-[radial-gradient(closest-side,rgb(255_255_255/0.16),transparent)]"
      />
      <div className="flex items-center gap-2.5">
        <img src={mark} alt="" className="size-9 drop-shadow-[0_6px_10px_rgb(8_20_63/0.35)]" />
        {price && (
          <span className="flex h-6 items-center rounded-full bg-white/15 px-2.5 text-[12px] font-medium ring-1 ring-white/25 ring-inset">
            {PRICE} once
          </span>
        )}
      </div>
      <h2 className="mt-4 text-[21px] leading-tight font-semibold tracking-[-0.02em] text-balance">{title}</h2>
      <p className="mt-1.5 max-w-[38ch] text-[13.5px] leading-[1.5] text-pretty text-white">{children}</p>
      {aside}
    </div>
  );
}

export function FeatureList({
  features = PRO_FEATURES,
  heading,
  className,
}: {
  features?: typeof PRO_FEATURES;
  heading?: string;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      {heading && <h3 className="text-[12.5px] font-medium text-muted-foreground">{heading}</h3>}
      <ul className="flex flex-col gap-3">
        {features.map(({ id, icon: FeatureIcon, title, body }) => (
          <li key={id} className="flex items-start gap-3">
            <span className="mt-px grid size-7 shrink-0 place-items-center rounded-lg bg-primary/[0.08] text-primary dark:bg-primary/[0.16] dark:text-[oklch(0.78_0.12_256)]">
              <FeatureIcon className="size-4" stroke={1.75} />
            </span>
            <span className="flex min-w-0 flex-col">
              <span className="text-[13.5px] font-medium">{title}</span>
              <span className="text-[12.5px] leading-[1.45] text-muted-foreground">{body}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Buy, and a box for the license key Polar emails afterwards. The checkout
 * opens in a tab; once the key checks out, the sheet notices by itself.
 */
export function BuyButtons({
  className,
  align = "center",
  note,
}: {
  className?: string;
  /** Said beside the button in place of the payment line. */
  note?: ReactNode;
  /** "row" puts the note beside the button, for a wide page. */
  align?: "center" | "start" | "row";
}) {
  const [state, setState] = useState<"idle" | "opening" | "waiting" | "error">("idle");
  const [keyOpen, setKeyOpen] = useState(false);
  const buy = async () => {
    setState("opening");
    try {
      await request("pro:buy", null);
      setState("waiting");
      setKeyOpen(true);
    } catch {
      setState("error");
    }
  };
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      <div className={cn("flex gap-2.5", align === "row" ? "flex-wrap items-center gap-x-5" : "flex-col")}>
        <Button
          size="lg"
          className={cn("h-10 rounded-lg text-[14px]", align === "row" ? "px-5" : "w-full")}
          disabled={state === "opening"}
          onClick={() => void buy()}
        >
          {state === "opening" ? "Opening checkout…" : `Get Pebble Pro for ${PRICE}`}
        </Button>
        <p
          className={cn(
            "flex flex-wrap items-center gap-x-1 text-[12.5px] text-muted-foreground",
            align === "center" ? "justify-center text-center" : "justify-start text-left",
            align === "row" && "min-w-0 flex-1",
          )}
          aria-live="polite"
        >
          {state === "waiting" ? (
            "After paying, Polar emails you a license key. Paste it below."
          ) : state === "error" ? (
            <span className="text-destructive">Couldn't open checkout. Check your connection and try again.</span>
          ) : (
            <>
              {note ?? "One payment, no subscription."}
              {!keyOpen && (
                <button
                  type="button"
                  onClick={() => setKeyOpen(true)}
                  className="rounded-sm font-medium text-foreground underline decoration-foreground/30 underline-offset-2 transition-[text-decoration-color] duration-150 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  I have a key
                </button>
              )}
            </>
          )}
        </p>
      </div>
      {keyOpen && <KeyForm autoFocus={state !== "waiting"} className={align === "row" ? "max-w-[460px]" : undefined} />}
    </div>
  );
}

/** For Pro features left in place for free users: what it is, and the way to unlock it. */
export function LockedNote({ feature, children }: { feature: ProFeature; children: ReactNode }) {
  const upgrade = useUpgrade();
  return (
    <div className="flex items-center justify-between gap-4 px-4 py-3">
      <span className="flex min-w-0 items-center gap-2 text-[13px] text-muted-foreground">
        <ProBadge />
        <span className="min-w-0">{children}</span>
      </span>
      <Button size="sm" variant="outline" className="rounded-md" onClick={() => upgrade(feature)}>
        Unlock
      </Button>
    </div>
  );
}
