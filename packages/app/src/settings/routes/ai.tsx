import { createFileRoute } from "@tanstack/react-router";
import * as settings from "@/lib/storage";
import { preloadStored } from "@/lib/use-stored";
import { AiPage } from "../pages/ai";

export const Route = createFileRoute("/ai")({
  staticData: { title: "AI rewrites" },
  loader: () =>
    preloadStored([
      settings.rewritesEnabled,
      settings.provider,
      settings.chatgptCredentials,
      settings.chatgptModel,
      settings.chatgptEffort,
      settings.openrouterKey,
      settings.openrouterModel,
      settings.openrouterEffort,
      settings.highlightChanges,
      settings.writingMode,
      settings.styles,
      settings.defaultStyleId,
    ]),
  component: AiPage,
});
