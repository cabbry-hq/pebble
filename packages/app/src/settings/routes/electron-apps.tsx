import { createFileRoute } from "@tanstack/react-router";
import { ElectronAppsPage } from "../pages/electron-apps";

export const Route = createFileRoute("/electron-apps")({
  staticData: { title: "Electron apps" },
  component: ElectronAppsPage,
});
