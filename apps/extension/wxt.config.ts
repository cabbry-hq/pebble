import { join, resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import type { Plugin as PostCssPlugin } from "postcss";
import type { Plugin as VitePlugin } from "vite";
import { defineConfig } from "wxt";

/**
 * The Island lives in a shadow root on someone else's page, where `rem`
 * follows *their* `<html>` font-size (62.5% sites would shrink it). Pin every
 * `rem` to 16px so the UI renders identically everywhere. Harmless on our own
 * pages, whose root font-size is already 16px.
 */
const remToPx = (): PostCssPlugin => ({
  postcssPlugin: "pebble-rem-to-px",
  Declaration(decl) {
    if (!decl.value.includes("rem")) return;
    decl.value = decl.value.replace(
      /(-?\d*\.?\d+)rem\b/g,
      (_, n: string) => `${Number((parseFloat(n) * 16).toFixed(4))}px`,
    );
  },
});

/**
 * Tailwind gives its variables (`--tw-scale-y`, `--tw-shadow`, …) their
 * starting values through `@property`, which a shadow root ignores: there
 * `scale`, `translate`, `shadow` and `ring` utilities read an unset variable
 * and drop out. Tailwind ships plain fallbacks for browsers without
 * `@property` behind an `@supports`; the Island's stylesheet always uses them.
 */
const shadowRootDefaults = (): PostCssPlugin => ({
  postcssPlugin: "pebble-shadow-root-defaults",
  AtRule: {
    supports(rule) {
      if (!rule.source?.input.file?.includes("/components/island/island.css")) return;
      if (rule.parent?.type === "atrule" && (rule.parent as typeof rule).params === "properties")
        rule.replaceWith(rule.nodes ?? []);
    },
  },
});

/** What the extension shares with the desktop app: the Island, Settings, onboarding, the engines. */
const shared = resolve(import.meta.dirname, "../../packages/app");

/**
 * `@/` is the shared package's src/; this app's own files use `~/`. WXT points
 * `@` at this app's src/ and can't be told otherwise, so this plugin's config
 * runs after WXT's ("post") and replaces it (a later alias object wins).
 */
const sharedAlias = (): VitePlugin => ({
  name: "pebble-shared-alias",
  enforce: "post",
  config: () => ({ resolve: { alias: { "@": join(shared, "src") } } }),
});

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  // The store zip keeps its name, pebble-<version>-chrome.zip, under the scoped package name.
  zip: { name: "pebble" },
  modules: ["@wxt-dev/module-react"],
  react: {
    // React Compiler, through plugin-react's native (oxc) port: memoises every
    // component and hook at build time. Experimental upstream.
    vite: { compiler: true },
    // Options page routes: generates routeTree.gen.ts and gives each page its
    // own chunk. It must transform route files before React's JSX plugin does.
    vitePluginsBefore: [
      tanstackRouter({
        target: "react",
        autoCodeSplitting: true,
        routesDirectory: join(shared, "src/settings/routes"),
        generatedRouteTree: join(shared, "src/settings/routeTree.gen.ts"),
      }),
    ],
  },
  webExt: {
    disabled: true,
  },
  vite: () => ({
    plugins: [sharedAlias(), tailwindcss()],
    // One React, though the shared package and this app each depend on it.
    resolve: { dedupe: ["react", "react-dom"] },
    css: { postcss: { plugins: [remToPx(), shadowRootDefaults()] } },
    // Chromium only (see manifest). Older targets make the CSS minifier rewrite
    // backdrop-filter to the -webkit- form Chrome ignores and flatten color-mix().
    build: { target: "chrome123", cssTarget: "chrome123" },
  }),
  // Entrypoints and `~/` imports live under src/; the words and icons are shared.
  srcDir: "src",
  publicDir: join(shared, "public"),
  hooks: {
    // Harper's WebAssembly (grammar Marks), copied from the package at build
    // time rather than committed: 20 MB that changes with each Harper release.
    "build:publicAssets"(wxt, files) {
      // The package doesn't export the file, so it's found on disk.
      const wasm = join(shared, "node_modules/harper.js/dist/harper_wasm_bg.wasm");
      files.push({ absoluteSrc: wasm, relativeDest: "harper/harper.wasm" });
    },
    // The Island lab (worst-case fixtures) is a dev tool: never ship it.
    "entrypoints:resolved"(wxt, entrypoints) {
      if (wxt.config.mode !== "production") return;
      const lab = entrypoints.findIndex((e) => e.name === "island-lab");
      if (lab >= 0) entrypoints.splice(lab, 1);
    },
  },
  // `pnpm dev` builds are named "Dev: Pebble", to tell them apart from a release in chrome://extensions.
  manifest: ({ mode }) => ({
    name: mode === "development" ? "Dev: Pebble" : "Pebble",
    description: "Spelling and grammar help while you type on any site, plus AI rewrites on a held key.",
    permissions: ["storage", "tabs"],
    host_permissions: [
      // ChatGPT sign-in and Codex calls, made from the background worker.
      "https://chatgpt.com/*",
      "https://auth.openai.com/*",
      "https://openrouter.ai/*",
    ],
    action: { default_title: "Pebble" },
    // Harper (grammar Marks) is WebAssembly, compiled in the background worker.
    content_security_policy: {
      extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';",
    },
  }),
});
