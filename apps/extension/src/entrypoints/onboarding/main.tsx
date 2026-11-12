import "@fontsource-variable/geist";
import "@/styles/globals.css";
import "./style.css";
import React from "react";
import ReactDOM from "react-dom/client";
import { syncDocumentTheme } from "@/lib/theme";
import { App } from "./App";

syncDocumentTheme();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
