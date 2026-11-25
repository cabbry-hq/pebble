import { createFileRoute } from "@tanstack/react-router";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { KeyboardPage } from "../pages/keyboard";

export const Route = createFileRoute("/keyboard")({
  staticData: { title: "Keyboard" },
  loader: () => preloadStored([settings.chargeKey, settings.chargeMs]),
  component: KeyboardPage,
});
