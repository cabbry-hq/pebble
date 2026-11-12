import "~/host";
import "@fontsource-variable/geist";
import "@/styles/globals.css";
import "@/onboarding/style.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { syncDocumentTheme } from "@/lib/theme";
import { App } from "@/onboarding/App";

/** Setup, opened on first start and from Settings: the extension's onboarding card. */
syncDocumentTheme();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
