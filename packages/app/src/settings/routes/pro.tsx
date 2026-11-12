import { createFileRoute } from "@tanstack/react-router";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { ProPage } from "../pages/pro";

export const Route = createFileRoute("/pro")({
  staticData: { title: "Pebble Pro" },
  loader: () => preloadStored([settings.license]),
  component: ProPage,
});
