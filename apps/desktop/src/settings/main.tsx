import "~/host";
import "@fontsource-variable/geist";
import "@/styles/globals.css";
import { RouterProvider } from "@tanstack/react-router";
import React from "react";
import ReactDOM from "react-dom/client";
import { syncDocumentTheme } from "@/lib/theme";
import { router } from "@/settings/router";

/** Settings in its own window, the same pages as the extension's options tab. */
syncDocumentTheme();
// Switching between a short page and a long one never shifts the layout sideways.
document.documentElement.style.scrollbarGutter = "stable";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RouterProvider router={router} />
  </React.StrictMode>,
);
