import { createFileRoute } from "@tanstack/react-router";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { WebsitesPage } from "../pages/places";

export const Route = createFileRoute("/websites")({
  staticData: { title: "Websites" },
  loader: () => preloadStored([settings.disabledSites, settings.appNames]),
  component: WebsitesPage,
});
