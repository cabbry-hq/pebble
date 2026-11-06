import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { StylesPage } from "../pages/styles";

export const Route = createFileRoute("/styles")({
  staticData: { title: "Styles" },
  // ?site= comes from the popup or a tip: start the per-site row for that site.
  validateSearch: z.object({
    site: z.string().max(253).optional().catch(undefined),
    // ?prompt= comes from a tip: an instruction typed often, kept as a new Style.
    prompt: z.string().max(2000).optional().catch(undefined),
  }),
  loader: () =>
    preloadStored([settings.styles, settings.defaultStyleId, settings.siteStyles, settings.license]),
  component: StylesPage,
});
