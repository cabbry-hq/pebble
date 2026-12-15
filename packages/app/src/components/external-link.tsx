import type { ReactNode } from "react";
import { host } from "@/lib/host";

/**
 * A link to a page on the web. It stays a real link (hover shows where it
 * goes, it can be copied) but opens through the host, since a popup or the
 * desktop app's window can't open a new tab by itself, and the desktop app
 * opens it in the writer's browser.
 */
export function ExternalLink({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className={className}
      onClick={(e) => {
        e.preventDefault();
        void host().openUrl(href);
      }}
    >
      {children}
    </a>
  );
}
