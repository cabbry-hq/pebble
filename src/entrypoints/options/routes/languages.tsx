import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { LanguagesPage } from "../pages/languages";

export const Route = createFileRoute("/languages")({
  staticData: { title: "Languages" },
  // ?lang= comes from a tip on a page in that language: look it up for the writer.
  validateSearch: z.object({
    lang: z.string().max(12).optional().catch(undefined),
  }),
  loader: () => preloadStored([settings.languages, settings.license]),
  component: LanguagesPage,
});
