import { createFileRoute } from "@tanstack/react-router";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { LanguagesPage } from "../pages/languages";

export const Route = createFileRoute("/languages")({
  staticData: { title: "Languages" },
  loader: () => preloadStored([settings.languages, settings.license]),
  component: LanguagesPage,
});
