import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import type { Plugin as PostCssPlugin } from "postcss";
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
      if (!rule.source?.input.file?.includes("/entrypoints/content/style.css")) return;
      if (rule.parent?.type === "atrule" && (rule.parent as typeof rule).params === "properties")
        rule.replaceWith(rule.nodes ?? []);
    },
  },
});

/**
 * onnxruntime-web points at its WebAssembly with `new URL(…, import.meta.url)`,
 * which Vite turns into the file inlined as base64 in the bundled worker (twice:
 * 40 MB). Pebble hands the runtime the file's bytes itself (src/lib/marks/model),
 * so the reference only has to stay a string Vite leaves alone.
 */
const ortWasmByHand = () => ({
  name: "pebble-ort-wasm-by-hand",
  enforce: "pre" as const,
  transform(code: string, id: string) {
    if (!id.includes("onnxruntime-web/dist/")) return;
    return code.replaceAll(
      'new URL("ort-wasm-simd-threaded.wasm",import.meta.url)',
      'new URL("ort-wasm-simd-threaded.wasm",self.location.href)',
    );
  },
});

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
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
        routesDirectory: "src/entrypoints/options/routes",
        generatedRouteTree: "src/entrypoints/options/routeTree.gen.ts",
      }),
    ],
  },
  webExt: {
    disabled: true,
  },
  vite: () => ({
    plugins: [tailwindcss(), ortWasmByHand()],
    css: { postcss: { plugins: [remToPx(), shadowRootDefaults()] } },
    // Chromium only (see manifest). Older targets make the CSS minifier rewrite
    // backdrop-filter to the -webkit- form Chrome ignores and flatten color-mix().
    build: { target: "chrome123", cssTarget: "chrome123" },
  }),
  // Entrypoints, public assets and `@/` imports all live under src/.
  srcDir: "src",
  hooks: {
    // Harper's WebAssembly (grammar Marks), copied from the package at build
    // time rather than committed: 20 MB that changes with each Harper release.
    "build:publicAssets"(wxt, files) {
      // The package doesn't export the file, so it's found on disk.
      const wasm = resolve(wxt.config.root, "node_modules/harper.js/dist/harper_wasm_bg.wasm");
      files.push({ absoluteSrc: wasm, relativeDest: "harper/harper.wasm" });
      // onnxruntime-web's WebAssembly, for Pebble's own grammar model.
      const ort = resolve(wxt.config.root, "node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm");
      files.push({ absoluteSrc: ort, relativeDest: "ort/ort-wasm-simd-threaded.wasm" });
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
    description: "Spelling help while you type on any site, plus AI rewrites on a held key.",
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
