import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import { SITE_KINDS } from "@/lib/site-kinds";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { AiPage } from "../pages/ai";

/** What a link may send for Styles, at the bottom of the page (`/styles` brings these here). */
export const stylesSearch = z.object({
  // ?site= comes from the popup or a tip: start the per-site row for that site.
  site: z.string().max(253).optional().catch(undefined),
  // ?kind= comes with a tip's site: what's written there, so it gets a Style that suits it.
  kind: z.enum(SITE_KINDS).optional().catch(undefined),
  // ?prompt= comes from a tip: an instruction typed often, kept as a new Style.
  prompt: z.string().max(2000).optional().catch(undefined),
});

export const Route = createFileRoute("/ai")({
  staticData: { title: "AI rewrites" },
  validateSearch: stylesSearch,
  loader: () =>
    preloadStored([
      settings.rewritesEnabled,
      settings.provider,
      settings.chatgptCredentials,
      settings.chatgptModel,
      settings.chatgptEffort,
      settings.openrouterKey,
      settings.openrouterModel,
      settings.openrouterEffort,
      settings.highlightChanges,
      settings.writingMode,
      settings.styles,
      settings.defaultStyleId,
      settings.siteStyles,
      settings.license,
    ]),
  component: AiPage,
});
