import {
  IconArrowUpRight,
  IconApps,
  IconBook2,
  IconCloud,
  IconDeviceDesktop,
  IconKeyboard,
  IconLanguage,
  IconMoon,
  IconPalette,
  IconSettings2,
  IconSlash,
  IconSparkle2,
  IconDiamond,
  IconSun,
  IconWorld,
  IconWorldWww,
  type Icon,
} from "@tabler/icons-react";
import type { Hotkey } from "@tanstack/react-hotkeys";
import { Link, useRouterState } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { DiscordLink, DiscordMark } from "@/components/discord-link";
import { Tabs, TabsList, TabsTrigger } from "@/components/motion/tabs";
import { ProBadge, UpgradeProvider, useUpgrade } from "@/components/pro";
import { Button } from "@/components/ui/button";
import { host } from "@/lib/host";
import { KeyCaps } from "@/lib/keys";
import { PRICE, PRO_PITCH, usePro } from "@/lib/pro";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";

type Page = { to: string; label: string; icon: Icon; pro?: boolean; only?: () => boolean };

/** The nav, in groups split by a hairline: writing, words, keys, account. */
const SECTIONS: Page[][] = [
  [
    { to: "/general", label: "General", icon: IconSettings2 },
    { to: "/ai", label: "AI rewrites", icon: IconSparkle2 },
    { to: "/styles", label: "Styles", icon: IconPalette },
    { to: "/snippets", label: "Snippets", icon: IconSlash },
  ],
  [
    { to: "/words", label: "Words", icon: IconBook2 },
    { to: "/languages", label: "Languages", icon: IconLanguage, pro: true },
  ],
  [
    { to: "/keyboard", label: "Keyboard", icon: IconKeyboard },
    // Where Pebble is off, and on Linux the Electron apps it can open up.
    { to: "/apps", label: "Apps", icon: IconApps, only: () => host().kind === "desktop" },
    { to: "/websites", label: "Websites", icon: IconWorldWww, only: () => host().kind !== "desktop" },
  ],
  [{ to: "/backup", label: "Backup & sync", icon: IconCloud }],
];

/** The pages this host has. */
const shown = (pages: Page[]) => pages.filter((p) => p.only?.() ?? true);

const NAV_LINK = cn(
  "group/nav flex h-8 shrink-0 items-center gap-2.5 rounded-md px-2.5 text-[13px] whitespace-nowrap outline-none",
  "text-muted-foreground transition-[color,background-color] duration-150 hover:bg-foreground/[0.045] hover:text-foreground",
  "focus-visible:ring-2 focus-visible:ring-ring",
  "data-[status=active]:bg-foreground/[0.07] data-[status=active]:font-medium data-[status=active]:text-foreground",
);

/**
 * A full-height sidebar beside a centred column, like a desktop app's
 * settings. Narrow windows get the nav as a scrolling row on top instead.
 */
export function Shell({ children }: { children: ReactNode }) {
  return (
    <UpgradeProvider>
      <div className="flex min-h-dvh bg-background">
        {/* The ground runs the page's full height; the nav inside stays in view. */}
        <div className="hidden w-[236px] shrink-0 border-r border-border bg-sidebar md:block">
          <aside className="sticky top-0 flex h-dvh flex-col px-3 pt-5 pb-4">
            <Brand className="px-2.5" />
            <nav aria-label="Settings" className="mt-6 flex flex-col">
              {SECTIONS.map((section, i) => (
                <div key={i} className={cn("flex flex-col gap-px", i > 0 && "mt-2.5 border-t border-border pt-2.5")}>
                  {shown(section).map((page) => (
                    <NavLink key={page.to} page={page} />
                  ))}
                </div>
              ))}
            </nav>
            <div className="mt-auto flex flex-col gap-4">
              <div className="flex flex-col gap-2">
                <Feedback />
                <PlanCard />
              </div>
              <ThemeSwitcher className="px-1" />
            </div>
          </aside>
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          {/* Narrow windows: brand, then the pages as a row. */}
          <header className="flex flex-col gap-3 border-b border-border bg-sidebar px-5 pt-4 pb-2 md:hidden">
            <Brand />
            <nav aria-label="Settings" className="-mx-5 flex [scrollbar-width:none] gap-1 overflow-x-auto px-5">
              {shown(SECTIONS.flat()).map((page) => (
                <NavLink key={page.to} page={page} />
              ))}
              <NavLink page={{ to: "/pro", label: "Pebble Pro", icon: IconDiamond }} />
            </nav>
          </header>
          <main className="mx-auto flex w-full max-w-[700px] flex-col gap-10 px-5 pt-10 pb-24 sm:px-10 md:pt-14">
            {children}
          </main>
          <div className="flex flex-col items-center gap-4 pb-10 md:hidden">
            <Feedback />
            <ThemeSwitcher />
          </div>
        </div>
      </div>
    </UpgradeProvider>
  );
}

function Brand({ className }: { className?: string }) {
  const pro = usePro();
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      {/* 96px source for a sharp mark on 2x+ screens. */}
      <img src="/icon/96.png" alt="" className="size-6" />
      <span className="text-[15px] font-semibold tracking-[-0.015em]">Pebble</span>
      {pro && <ProBadge />}
    </span>
  );
}

function NavLink({ page }: { page: Page }) {
  const PageIcon = page.icon;
  return (
    // The active link gets aria-current="page" and data-status="active".
    <Link to={page.to} className={NAV_LINK}>
      <PageIcon
        aria-hidden
        className="size-4 shrink-0 opacity-80 group-data-[status=active]/nav:opacity-100"
        stroke={1.75}
      />
      <span className="flex-1">{page.label}</span>
    </Link>
  );
}

/** The way to the Discord, to say something's wrong or ask for something. */
function Feedback() {
  return (
    <DiscordLink className={NAV_LINK}>
      <DiscordMark />
      <span className="flex-1">Feedback on Discord</span>
      <IconArrowUpRight aria-hidden className="size-3.5 shrink-0 opacity-70" stroke={1.75} />
    </DiscordLink>
  );
}

/** The sidebar's foot: the way to Pro, or a quiet note that it's there. */
function PlanCard() {
  const pro = usePro();
  const upgrade = useUpgrade();
  const onPro = useRouterState({ select: (s) => s.location.pathname === "/pro" });
  if (pro === undefined) return null;
  // On the Pro page itself the card would only repeat it, so it's a place you are.
  if (pro || onPro) {
    return (
      <Link to="/pro" className={cn(NAV_LINK, "h-auto py-2")}>
        <IconDiamond
          aria-hidden
          className="size-4 shrink-0 text-primary dark:text-[oklch(0.78_0.12_256)]"
          stroke={1.75}
        />
        <span className="flex-1">Pebble Pro</span>
      </Link>
    );
  }
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border border-border bg-card p-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.04)]">
      <div className="flex flex-col gap-0.5">
        <span className="text-[13px] font-semibold tracking-[-0.01em]">Pebble Pro</span>
        <span className="text-[12px] leading-[1.45] text-muted-foreground">
          {PRO_PITCH} {PRICE} once.
        </span>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" className="h-7 rounded-md px-2.5 text-[12.5px]" onClick={() => upgrade()}>
          Upgrade
        </Button>
        <Link
          to="/pro"
          className="rounded-sm px-1 text-[12.5px] text-muted-foreground transition-[color] duration-150 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          Learn more
        </Link>
      </div>
    </div>
  );
}

const THEMES: { value: settings.ThemeSetting; label: string; icon: Icon }[] = [
  { value: "light", label: "Light", icon: IconSun },
  { value: "dark", label: "Dark", icon: IconMoon },
  { value: "system", label: "System", icon: IconDeviceDesktop },
  { value: "page", label: "Match each site (settings follow the system)", icon: IconWorld },
];

/** Light / dark / system / match site, for the popup, this page and the Island on every site. */
export function ThemeSwitcher({ className }: { className?: string }) {
  const [value, setValue] = useStored(settings.theme);
  return (
    <div className={cn("flex items-center justify-between gap-3", className)}>
      <span id="theme-label" className="text-[12px] text-muted-foreground">
        Appearance
      </span>
      <Tabs variant="segment" value={value ?? "system"} onValueChange={(v) => setValue(v as settings.ThemeSetting)}>
        <TabsList aria-labelledby="theme-label" className="bg-foreground/[0.05] p-0.5">
          {/* Desktop has no sites to match. */}
          {THEMES.filter((t) => t.value !== "page" || host().kind !== "desktop").map(
            ({ value: v, label, icon: ThemeIcon }) => (
              <TabsTrigger
                key={v}
                value={v}
                title={label}
                className="px-1.5 py-1 [&>[data-tabs-label]]:text-foreground"
                indicatorClassName="bg-background shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:bg-white/[0.13] dark:shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07),0_1px_2px_rgb(0_0_0/0.4)]"
              >
                {/* As content, not `icon`: that slot keeps a gap for a label, and these have none. */}
                <ThemeIcon className="size-3.5" stroke={1.75} aria-hidden />
                <span className="sr-only">{label}</span>
              </TabsTrigger>
            ),
          )}
        </TabsList>
      </Tabs>
    </div>
  );
}

export function PageHeader({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <header className="flex items-end justify-between gap-6">
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1 className="text-[22px] leading-tight font-semibold tracking-[-0.022em] text-balance">{title}</h1>
        {children && (
          <p className="max-w-[62ch] text-[13.5px] leading-[1.55] text-pretty text-muted-foreground">{children}</p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </header>
  );
}

/** The panel every settings list sits on: one flat surface, rows split by hairlines. */
export const PANEL =
  "flex flex-col divide-y divide-border overflow-hidden rounded-xl border border-border bg-card shadow-[0_1px_2px_rgb(0_0_0/0.035)] dark:shadow-none";

/**
 * A picture inside a panel: its own ground, full-bleed between the panel's
 * hairlines, showing what the settings below it do. Decorative to assistive
 * tech; the rows say the same in words.
 */
export function Stage({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div aria-hidden className={cn("bg-muted/55 px-5 py-6 dark:bg-foreground/[0.025]", className)}>
      {children}
    </div>
  );
}

/** A titled list of settings rows: one panel per concern, never nested. */
export function Group({
  title,
  description,
  children,
  className,
  action,
}: {
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <section className={cn("flex flex-col gap-3", className)}>
      {(title || description || action) && (
        <div className="flex items-end justify-between gap-4">
          <div className="flex min-w-0 flex-col gap-0.5">
            {title && <h2 className="flex items-center gap-2 text-[14px] font-semibold tracking-[-0.01em]">{title}</h2>}
            {description && <p className="text-[13px] leading-5 text-pretty text-muted-foreground">{description}</p>}
          </div>
          {action}
        </div>
      )}
      <div className={PANEL}>{children}</div>
    </section>
  );
}

export function Row({
  label,
  hint,
  children,
  stacked,
  htmlFor,
  highlighted,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
  stacked?: boolean;
  htmlFor?: string;
  /** A link pointed here (?focus=): tint the row so the eye lands on it. */
  highlighted?: boolean;
}) {
  const Label = htmlFor ? "label" : "div";
  return (
    <div
      className={cn(
        "flex min-h-[52px] gap-4 px-4 py-3 transition-[background-color] duration-700",
        stacked ? "flex-col gap-3" : "items-center justify-between",
        highlighted && "bg-primary/[0.07] dark:bg-primary/[0.12]",
      )}
    >
      <div className="flex min-w-0 flex-col gap-0.5">
        <Label htmlFor={htmlFor} className="text-[13.5px] font-medium">
          {label}
        </Label>
        {hint && <div className="text-[12.5px] leading-[18px] text-pretty text-muted-foreground">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

/** A hotkey as separate keycaps: Ctrl + Shift + . */
export function Shortcut({ hotkey, className }: { hotkey: Hotkey; className?: string }) {
  return <KeyCaps hotkey={hotkey} className={className} />;
}
