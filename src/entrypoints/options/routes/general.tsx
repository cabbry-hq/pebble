import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { GeneralPage } from "../pages/general";

export const Route = createFileRoute("/general")({
  staticData: { title: "General" },
  // ?focus=rewrites points at one setting (the AI page links to it).
  validateSearch: z.object({
    focus: z.enum(["rewrites"]).optional().catch(undefined),
  }),
  loader: () =>
    preloadStored([
      settings.candidatesEnabled,
      settings.marksEnabled,
      settings.grammarEnabled,
      settings.grammarModelEnabled,
      settings.markStyle,
      settings.englishVariant,
      settings.rewritesEnabled,
      settings.chargeKey,
      settings.disabledSites,
      settings.tipsEnabled,
    ]),
  component: GeneralPage,
});
