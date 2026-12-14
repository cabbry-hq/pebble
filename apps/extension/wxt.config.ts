import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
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

/** The workspace: what the Firefox sources zip is made from. */
const workspace = resolve(import.meta.dirname, "../..");
/** What the extension shares with the desktop app: the Island, Settings, onboarding, the engines. */
const shared = join(workspace, "packages/app");

/**
 * The oldest browsers the build is for. Chrome: older targets make the CSS
 * minifier rewrite backdrop-filter to the -webkit- form Chrome ignores and
 * flatten color-mix(). Firefox: 140 is the first to show the add-on's data
 * declaration when it's installed (see the manifest).
 */
const TARGETS = { chrome: "chrome123", firefox: "firefox140" };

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
  // Firefox takes Manifest V3 as Chrome does, so both read one manifest (WXT would give Firefox V2).
  manifestVersion: 3,
  zip: {
    // The store zips keep their names, pebble-<version>-chrome.zip and -firefox.zip, under the scoped package name.
    name: "pebble",
    // Mozilla's reviewers build the Firefox zip themselves, from pebble-<version>-sources.zip:
    // the extension, the package it shares with the desktop app, and what pnpm needs to install them.
    // Tailwind reads every file here that git would keep (tests and docs too) for class names, so
    // all of them go in, with the list of what git ignores: the reviewer's build is then the same.
    // (WXT leaves tests out by default; the config:resolved hook below puts them back.)
    sourcesRoot: workspace,
    includeSources: [
      ".gitignore",
      "package.json",
      "pnpm-lock.yaml",
      "pnpm-workspace.yaml",
      "turbo.json",
      "apps/extension/**",
      // The build settings (Polar's public ids, which the built add-on carries anyway).
      "apps/extension/.env",
      "apps/extension/.{env.example,oxlintrc.json,oxfmtrc.json}",
      "packages/app/**",
      "packages/app/.{oxlintrc.json,oxfmtrc.json}",
      // The lockfile lists the desktop app, so pnpm wants its package.json; its code stays out.
      "apps/desktop/package.json",
    ],
    // What git ignores under the benchmark.
    excludeSources: ["apps/extension/bench/py/.venv/**", "apps/extension/bench/spell/.old/**", "**/__pycache__/**"],
  },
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
  vite: ({ browser }) => {
    const target = browser === "firefox" ? TARGETS.firefox : TARGETS.chrome;
    return {
      plugins: [sharedAlias(), tailwindcss()],
      // One React, though the shared package and this app each depend on it.
      resolve: { dedupe: ["react", "react-dom"] },
      css: { postcss: { plugins: [remToPx(), shadowRootDefaults()] } },
      build: { target, cssTarget: target },
    };
  },
  // Entrypoints and `~/` imports live under src/; the words and icons are shared.
  srcDir: "src",
  publicDir: join(shared, "public"),
  hooks: {
    // WXT's default excludeSources drops tests (*.test.ts, __tests__), which Tailwind reads for
    // class names like any other file: without them the reviewers' stylesheet could differ.
    "config:resolved"(wxt) {
      wxt.config.zip.excludeSources = wxt.config.zip.excludeSources.filter(
        (glob) => !glob.includes("__tests__") && !glob.includes("test|spec"),
      );
    },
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
    // .env goes into the sources zip for Mozilla's reviewers, so it may hold only the build
    // settings (WXT_*, public ids the add-on carries anyway). Test keys belong in .env.local.
    // Without a .env (a fresh clone) the zips are made all the same, with Pro off.
    "zip:sources:start"(wxt) {
      const file = join(import.meta.dirname, ".env");
      if (!existsSync(file)) {
        wxt.logger.warn("No .env: these zips have Pro off, and the sources zip carries no build settings.");
        return;
      }
      const env = parseEnv(readFileSync(file, "utf8"));
      const other = Object.keys(env).filter((name) => !name.startsWith("WXT_"));
      if (other.length) throw new Error(`.env would ship in the sources zip: move ${other.join(", ")} to .env.local`);
    },
  },
  // The name is what the Chrome Web Store searches first, so it says what Pebble is, not only its
  // name; the toolbar button and Pebble's own pages still say "Pebble". `pnpm dev` builds are
  // named "Dev: Pebble", to tell them apart from a release in chrome://extensions.
  manifest: ({ mode, browser }) => ({
    // Firefox allows 45 characters, Chrome 75.
    name:
      mode === "development"
        ? "Dev: Pebble"
        : browser === "firefox"
          ? "Pebble: Spell Checker, Grammar & AI Rewrite"
          : "Pebble: Spell Checker, Grammar Check & AI Rewrite",
    description:
      "Free spell checker and grammar checker for any text box. Fixes typos as you type, offline and private. Hold Alt for AI rewrites.",
    // alarms: wakes the background every few minutes to sync (lib/sync).
    permissions: ["storage", "tabs", "alarms"],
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
    ...(browser === "firefox" && {
      browser_specific_settings: {
        gecko: {
          // Firefox needs an id of the add-on's own for Manifest V3.
          id: "pebble@cabbry.com",
          strict_min_version: `${TARGETS.firefox.replace("firefox", "")}.0`,
          // What leaves the add-on, shown when it's installed (Mozilla counts anything sent
          // outside it, whoever receives it). Spelling and grammar send nothing; the rest matches
          // the Chrome Web Store's privacy answers (store/listing.md):
          // - authenticationInfo: the ChatGPT sign-in tokens or OpenRouter key, sent to that
          //   provider; the Pro license key, sent to Polar to check it.
          // - personalCommunications: the text a Rewrite is asked for can be an email or a chat.
          // - websiteContent: that text, and the page's title, go to the AI the writer connected.
          // - browsingActivity: with them goes the site's name (pageContext in island/session/text.ts).
          // - technicalAndInteraction, optional: Pro sync sends settings (encrypted) to sync.cabbry.com,
          //   asked for when the writer turns sync on (dataConsent in lib/chrome-host.ts). Mozilla
          //   takes this one only as optional, which is also why the Polar label leaves out the OS.
          data_collection_permissions: {
            required: ["authenticationInfo", "personalCommunications", "websiteContent", "browsingActivity"],
            optional: ["technicalAndInteraction"],
          },
        },
      },
    }),
  }),
});
