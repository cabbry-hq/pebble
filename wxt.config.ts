import tailwindcss from "@tailwindcss/vite";
import type { Plugin as PostCssPlugin } from "postcss";
import { defineConfig } from "wxt";

/**
 * The Island lives in a shadow root on someone else's page, where `rem`
 * follows *their* `<html>` font-size (62.5% sites would shrink it). Pin every
 * `rem` to 16px so the UI renders identically everywhere. Harmless on our own
 * pages, whose root font-size is already 16px.
 */
const remToPx = (): PostCssPlugin => ({
  postcssPlugin: "dyslexia-rem-to-px",
  Declaration(decl) {
    if (!decl.value.includes("rem")) return;
    decl.value = decl.value.replace(
      /(-?\d*\.?\d+)rem\b/g,
      (_, n: string) => `${Number((parseFloat(n) * 16).toFixed(4))}px`,
    );
  },
});

// See https://wxt.dev/api/reference/wxt/interfaces/inlineconfig.html
export default defineConfig({
  modules: ["@wxt-dev/module-react"],
  webExt: {
    disabled: true,
  },
  vite: () => ({
    plugins: [tailwindcss()],
    css: { postcss: { plugins: [remToPx()] } },
    // Chromium only (see manifest). Older targets make the CSS minifier rewrite
    // backdrop-filter to the -webkit- form Chrome ignores and flatten color-mix().
    build: { target: "chrome123", cssTarget: "chrome123" },
  }),
  // Entrypoints, public assets and `@/` imports all live under src/.
  srcDir: "src",
  manifest: {
    name: "Dyslexia",
    description: "Spelling help while you type on any site, plus AI rewrites on a held key.",
    permissions: ["storage", "tabs"],
    host_permissions: [
      // ChatGPT sign-in and Codex calls, made from the background worker.
      "https://chatgpt.com/*",
      "https://auth.openai.com/*",
      "https://openrouter.ai/*",
    ],
    web_accessible_resources: [
      // The Island's font, loaded into the page with the FontFace API.
      { resources: ["fonts/*"], matches: ["<all_urls>"] },
    ],
    action: { default_title: "Dyslexia" },
  },
});
