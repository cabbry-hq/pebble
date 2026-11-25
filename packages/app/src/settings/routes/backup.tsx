import { createFileRoute } from "@tanstack/react-router";
import * as settings from "@/lib/storage";
import { syncState } from "@/lib/sync-state";
import { preloadStored } from "@/lib/use-stored";
import { BackupPage } from "../pages/backup";

export const Route = createFileRoute("/backup")({
  staticData: { title: "Backup & sync" },
  loader: () => preloadStored([settings.syncEnabled, settings.license, syncState]),
  component: BackupPage,
});
