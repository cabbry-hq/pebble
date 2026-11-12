import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { SnippetsPage } from "../pages/snippets";

export const Route = createFileRoute("/snippets")({
  staticData: { title: "Snippets" },
  // ?text= comes from a tip that offers to save something typed again and again.
  validateSearch: z.object({
    text: z.string().max(2000).optional().catch(undefined),
  }),
  loader: () => preloadStored([settings.snippets, settings.license]),
  component: SnippetsPage,
});
