import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

/** What the desktop app shares with the extension: the Island, Settings, onboarding, the engines. */
const shared = resolve(import.meta.dirname, "../../packages/app");

/**
 * Pro's build settings (WXT_POLAR_*, see .env.example), as the extension names them: from the
 * environment (as in CI), else this folder's .env, else the extension's, so one file serves both.
 * Vite reads only this folder's on its own; the extension's are added to import.meta.env here.
 */
const polar = (mode: string) => {
  const extension = loadEnv(mode, resolve(import.meta.dirname, "../extension"), "WXT_");
  const own = loadEnv(mode, import.meta.dirname, "WXT_");
  // An empty line here (a copied .env.example) doesn't hide the extension's value.
  const set = (env: Record<string, string>) => Object.entries(env).filter(([, value]) => value);
  return Object.fromEntries(
    [...set(extension), ...set(own)].map(([name, value]) => [`import.meta.env.${name}`, JSON.stringify(value)]),
  );
};

export default defineConfig(({ mode }) => ({
  // React Compiler, as in the extension (plugin-react's native port).
  plugins: [react({ compiler: true }), tailwindcss()],
  // "@" is the shared package, "~" this app's own src/ (as in the extension).
  resolve: {
    alias: { "@": resolve(shared, "src"), "~": resolve(import.meta.dirname, "src") },
    dedupe: ["react", "react-dom", "@tanstack/react-router"],
  },
  // The words and icons, served at /words/… like the extension's.
  publicDir: resolve(shared, "public"),
  envPrefix: ["VITE_", "WXT_"],
  define: polar(mode),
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
}));
