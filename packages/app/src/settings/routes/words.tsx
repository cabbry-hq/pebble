import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { WordsPage } from "../pages/words";

export const Route = createFileRoute("/words")({
  staticData: { title: "Words" },
  // ?q= is the list's filter, so a filtered list can be bookmarked or shared.
  validateSearch: z.object({
    q: z.string().optional().catch(undefined),
  }),
  loader: () => preloadStored([settings.personalWords]),
  component: WordsPage,
});
