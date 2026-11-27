import { IconBrandDiscordFilled } from "@tabler/icons-react";
import type { ReactNode } from "react";
import { host } from "@/lib/host";
import { cn } from "@/lib/utils";

/** Pebble's Discord, where people tell us what's broken or what they'd like. */
export const DISCORD_URL = "https://discord.gg/QJnDg6dk2x";

/** Discord's own blurple, so the mark reads as Discord at a glance. */
export function DiscordMark({ className }: { className?: string }) {
  return <IconBrandDiscordFilled aria-hidden className={cn("size-4 shrink-0 text-[#5865F2]", className)} />;
}

/**
 * A link to the Discord. It stays a real link (hover shows where it goes, it
 * can be copied) but opens through the host, since a popup or the desktop
 * app's window can't open a new tab by itself.
 */
export function DiscordLink({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <a
      href={DISCORD_URL}
      target="_blank"
      rel="noreferrer"
      className={className}
      onClick={(e) => {
        e.preventDefault();
        void host().openUrl(DISCORD_URL);
      }}
    >
      {children}
    </a>
  );
}
