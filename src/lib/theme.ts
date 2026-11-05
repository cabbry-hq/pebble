import { useEffect, useState } from "react";
import { quietly } from "@/lib/extension-context";
import { watchPageTheme } from "@/lib/page-theme";
import { theme, type ThemeSetting } from "@/lib/storage";

export type ResolvedTheme = "light" | "dark";

const DARK_QUERY = "(prefers-color-scheme: dark)";
/** Pages only: a synchronous copy, so the first paint is already in the right theme. */
const CACHE_KEY = "dyslexia-theme";

/** Extension pages have no site to match, so "page" means the system there. */
export function resolveTheme(setting: ThemeSetting): ResolvedTheme {
  if (setting === "light" || setting === "dark") return setting;
  return window.matchMedia(DARK_QUERY).matches ? "dark" : "light";
}

/**
 * The light/dark the user sees right now: their setting, or the OS when it's
 * "system". With `site`, "page" follows the site's own look (content scripts).
 */
export function useResolvedTheme({ site = false }: { site?: boolean } = {}): ResolvedTheme {
  const [setting, setSetting] = useState<ThemeSetting>("system");
  const [osDark, setOsDark] = useState(() => window.matchMedia(DARK_QUERY).matches);
  const [pageTheme, setPageTheme] = useState<ResolvedTheme | null>(null);
  const followPage = site && setting === "page";
  // Only watch the page while the setting asks for it.
  useEffect(() => (followPage ? watchPageTheme(setPageTheme) : undefined), [followPage]);
  useEffect(() => {
    void theme.getValue().then(setSetting);
    const unwatch = theme.watch((v) => setSetting(v ?? "system"));
    const media = window.matchMedia(DARK_QUERY);
    const onChange = () => setOsDark(media.matches);
    media.addEventListener("change", onChange);
    return () => {
      quietly(unwatch);
      media.removeEventListener("change", onChange);
    };
  }, []);
  if (setting === "light" || setting === "dark") return setting;
  if (followPage && pageTheme) return pageTheme;
  return osDark ? "dark" : "light";
}

/**
 * Keeps `.dark` on <html> in step with the setting, for extension pages.
 * Applies the cached value first so a dark-mode user never sees a white flash.
 */
export function syncDocumentTheme() {
  const root = document.documentElement;
  const apply = (setting: ThemeSetting) => {
    root.classList.toggle("dark", resolveTheme(setting) === "dark");
    try {
      localStorage.setItem(CACHE_KEY, setting);
    } catch {
      // Storage blocked: the theme still applies, it just isn't cached.
    }
  };
  let current: ThemeSetting = "system";
  try {
    current = (localStorage.getItem(CACHE_KEY) as ThemeSetting | null) ?? "system";
  } catch {
    // Fall through to "system".
  }
  apply(current);
  void theme.getValue().then((v) => apply((current = v)));
  theme.watch((v) => apply((current = v ?? "system")));
  window.matchMedia(DARK_QUERY).addEventListener("change", () => apply(current));
}
