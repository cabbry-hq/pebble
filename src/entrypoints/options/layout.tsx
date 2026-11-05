import type { Hotkey } from "@tanstack/react-hotkeys";
import { KeyCaps } from "@/lib/keys";
import {
  IconDeviceDesktop,
  IconMoon,
  IconSun,
  IconWorld,
  type Icon,
} from "@tabler/icons-react";
import type { ReactNode } from "react";
import { Tabs, TabsList, TabsTrigger } from "@/components/motion/tabs";
import * as settings from "@/lib/storage";
import { useStored } from "@/lib/use-stored";
import { cn } from "@/lib/utils";

export type PageId = "general" | "ai" | "keyboard" | "words";

export const PAGES: { id: PageId; label: string }[] = [
  { id: "general", label: "General" },
  { id: "ai", label: "AI rewrites" },
  { id: "keyboard", label: "Keyboard" },
  { id: "words", label: "Words" },
];

/**
 * One centred column pair, like a table of contents beside an article: a
 * light nav that stays in view next to the content, not a panel pinned to
 * the window edge. On narrow windows the nav becomes a row above the page.
 */
export function Shell({
  page,
  onNavigate,
  children,
}: {
  page: PageId;
  onNavigate: (page: PageId) => void;
  children: ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto flex max-w-[900px] flex-col gap-8 px-5 pt-8 pb-20 sm:flex-row sm:gap-14 sm:px-8 sm:pt-14">
        <aside className="flex shrink-0 flex-col gap-5 sm:sticky sm:top-14 sm:w-[160px] sm:self-start">
          <span className="flex items-center gap-2.5 text-[18px] font-semibold tracking-[-0.015em]">
            {/* 96px source for a sharp 28px mark on 2x+ screens. */}
            <img src="/icon/96.png" alt="" className="size-7" />
            Dyslexia
          </span>
          <nav
            aria-label="Settings"
            className="-mx-1 flex gap-1 overflow-x-auto px-1 sm:mx-0 sm:flex-col sm:gap-0 sm:overflow-visible sm:border-l sm:border-border sm:px-0"
          >
            {PAGES.map(({ id, label }) => {
              const active = id === page;
              return (
                <a
                  key={id}
                  href={`#${id}`}
                  aria-current={active ? "page" : undefined}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(id);
                  }}
                  className={cn(
                    "shrink-0 rounded-md px-2.5 py-1.5 text-[14px] whitespace-nowrap outline-none sm:-ml-px sm:rounded-none sm:border-l sm:py-1 sm:pl-3.5",
                    "transition-[color,border-color] duration-150 focus-visible:ring-2 focus-visible:ring-ring",
                    active
                      ? "bg-muted font-medium text-foreground sm:border-foreground sm:bg-transparent"
                      : "text-muted-foreground hover:text-foreground sm:border-transparent",
                  )}
                >
                  {label}
                </a>
              );
            })}
          </nav>
          <div className="hidden sm:block">
            <ThemeSwitcher />
          </div>
        </aside>
        <main className="flex min-w-0 flex-1 flex-col gap-9">{children}</main>
        <div className="flex justify-center sm:hidden">
          <ThemeSwitcher />
        </div>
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
export function ThemeSwitcher() {
  const [value, setValue] = useStored(settings.theme);
  return (
    <div className="flex flex-col gap-1.5">
      <span id="theme-label" className="text-[12px] text-muted-foreground">
        Appearance
      </span>
      <Tabs variant="segment" value={value ?? "system"} onValueChange={(v) => setValue(v as settings.ThemeSetting)}>
        <TabsList aria-labelledby="theme-label" className="bg-muted">
          {THEMES.map(({ value: v, label, icon: ThemeIcon }) => (
            <TabsTrigger
              key={v}
              value={v}
              icon={<ThemeIcon className="size-4" stroke={1.75} />}
              title={label}
              className="px-2 py-1.5 [&>[data-tabs-label]]:text-foreground"
              indicatorClassName="bg-background shadow-[0_1px_2px_rgb(0_0_0/0.12),0_0_0_0.5px_rgb(0_0_0/0.06)] dark:bg-secondary"
            >
              <span className="sr-only">{label}</span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
}

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex flex-col gap-1.5">
      <h1 className="text-[24px] leading-tight font-semibold tracking-[-0.02em] text-balance">{title}</h1>
      {children && <p className="max-w-[60ch] text-[14px] leading-[1.55] text-muted-foreground">{children}</p>}
    </header>
  );
}

/** A titled list of settings rows: one panel per concern, never nested. */
export function Group({
  title,
  description,
  children,
  className,
}: {
  title?: string;
  description?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex flex-col gap-2.5", className)}>
      {(title || description) && (
        <div className="flex flex-col gap-0.5 px-1">
          {title && <h2 className="text-[15px] font-semibold tracking-[-0.01em]">{title}</h2>}
          {description && <p className="text-[13px] leading-5 text-muted-foreground">{description}</p>}
        </div>
      )}
      <div className="flex flex-col divide-y divide-border overflow-hidden rounded-xl bg-card ring-1 ring-foreground/[0.07] dark:ring-foreground/[0.09]">
        {children}
      </div>
    </section>
  );
}

export function Row({
  label,
  hint,
  children,
  stacked,
  htmlFor,
}: {
  label: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
  stacked?: boolean;
  htmlFor?: string;
}) {
  const Label = htmlFor ? "label" : "div";
  return (
    <div className={cn("flex gap-4 px-4 py-3.5", stacked ? "flex-col gap-3" : "items-center justify-between")}>
      <div className="flex min-w-0 flex-col gap-0.5">
        <Label htmlFor={htmlFor} className="text-[14px] font-medium">
          {label}
        </Label>
        {hint && <div className="text-[13px] leading-5 text-muted-foreground">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

/** A hotkey as separate keycaps: Ctrl + Shift + . */
export function Shortcut({ hotkey, className }: { hotkey: Hotkey; className?: string }) {
  return <KeyCaps hotkey={hotkey} className={className} />;
}
