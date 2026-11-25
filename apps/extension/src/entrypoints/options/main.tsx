import "~/lib/use-chrome";
import "@fontsource-variable/geist";
import "@/styles/globals.css";
import { RouterProvider } from "@tanstack/react-router";
import React from "react";
import ReactDOM from "react-dom/client";
import { syncDocumentTheme } from "@/lib/theme";
import { router } from "@/settings/router";

syncDocumentTheme();
// Switching between a short page and a long one never shifts the layout sideways.
document.documentElement.style.scrollbarGutter = "stable";
// Links from before the router (options.html#words) still land on their page:
// on load, and when typed into an open tab. The capture listener runs before
// the router's own popstate listener, so the router only ever sees #/words.
const upgradeOldHash = () => {
  if (/^#[a-z]+$/.test(location.hash)) history.replaceState(history.state, "", `#/${location.hash.slice(1)}`);
};
upgradeOldHash();
window.addEventListener("popstate", upgradeOldHash, true);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
