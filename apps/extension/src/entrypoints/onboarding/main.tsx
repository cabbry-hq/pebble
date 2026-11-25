import "~/lib/use-chrome";
import "@fontsource-variable/geist";
import "@/styles/globals.css";
import "@/onboarding/style.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { syncDocumentTheme } from "@/lib/theme";
import { App } from "@/onboarding/App";

syncDocumentTheme();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
