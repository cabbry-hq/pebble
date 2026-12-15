import { IconBrandDiscordFilled } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { ExternalLink } from "@/components/external-link";
import { cn } from "@/lib/utils";

/** Pebble's Discord, where people tell us what's broken or what they'd like. */
export const DISCORD_URL = "https://discord.gg/QJnDg6dk2x";

/** Discord's own blurple, so the mark reads as Discord at a glance. */
export function DiscordMark({ className }: { className?: string }) {
  return <IconBrandDiscordFilled aria-hidden className={cn("size-4 shrink-0 text-[#5865F2]", className)} />;
}

/** A link to the Discord (`ExternalLink`). */
export function DiscordLink({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <ExternalLink href={DISCORD_URL} className={className}>
      {children}
    </ExternalLink>
  );
}
