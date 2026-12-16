import { createFileRoute } from "@tanstack/react-router";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { AppsPage } from "../pages/places";

export const Route = createFileRoute("/apps")({
  staticData: { title: "Apps" },
  loader: () => preloadStored([settings.disabledSites, settings.appNames]),
  component: AppsPage,
});
