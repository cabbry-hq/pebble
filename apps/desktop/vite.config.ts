import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/** What the desktop app shares with the extension: the Island, Settings, onboarding, the engines. */
const shared = resolve(import.meta.dirname, "../../packages/app");

export default defineConfig({
  // React Compiler, as in the extension (plugin-react's native port).
  plugins: [react({ compiler: true }), tailwindcss()],
  // "@" is the shared package, "~" this app's own src/ (as in the extension).
  resolve: {
    alias: { "@": resolve(shared, "src"), "~": resolve(import.meta.dirname, "src") },
    dedupe: ["react", "react-dom", "@tanstack/react-router"],
  },
  // The words and icons, served at /words/… like the extension's.
  publicDir: resolve(shared, "public"),
  // The Polar ids keep the extension's names (WXT_POLAR_*), from this folder's .env.
  envPrefix: ["VITE_", "WXT_"],
  // Tauri's dev server: a fixed port it points the webview at.
  server: { port: 1420, strictPort: true },
  clearScreen: false,
  build: {
    // WebView2 is evergreen Chromium, the same engine the extension targets.
    target: "chrome123",
    cssTarget: "chrome123",
    // The Island, and the two windows the tray and first start open.
    rollupOptions: {
      input: Object.fromEntries(
        ["island", "settings", "onboarding"].map((page) => [page, resolve(import.meta.dirname, `${page}.html`)]),
      ),
    },
  },
});
